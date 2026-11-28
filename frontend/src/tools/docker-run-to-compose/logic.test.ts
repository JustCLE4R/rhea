import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMPOSE_OPTIONS,
  SAMPLE_DOCKER_RUN,
  convertDockerRunToCompose,
  tokenizeDockerCommand,
  type DockerComposeOptions,
} from './logic';

function run(input: string, overrides: Partial<DockerComposeOptions> = {}) {
  return convertDockerRunToCompose(input, { ...DEFAULT_COMPOSE_OPTIONS, ...overrides });
}

describe('convertDockerRunToCompose', () => {
  it('returns empty output and no error for empty or whitespace input', () => {
    expect(run('')).toEqual({
      output: '',
      error: null,
      warnings: [],
      serviceName: null,
    });
    expect(run('   \n  ')).toEqual({
      output: '',
      error: null,
      warnings: [],
      serviceName: null,
    });
  });

  it('converts a full multi-line docker run command into valid Compose YAML', () => {
    const result = run(SAMPLE_DOCKER_RUN);
    expect(result.error).toBeNull();
    expect(result.serviceName).toBe('postgres-db');

    const parsed = load(result.output) as Record<string, unknown>;
    expect(parsed).toEqual({
      services: {
        'postgres-db': {
          image: 'postgres:16-alpine',
          container_name: 'postgres-db',
          restart: 'unless-stopped',
          ports: ['127.0.0.1:5432:5432'],
          volumes: [
            'pgdata:/var/lib/postgresql/data',
            './init.sql:/docker-entrypoint-initdb.d/init.sql:ro',
          ],
          environment: {
            POSTGRES_USER: 'tools_user',
            POSTGRES_PASSWORD: 'change_me_secret',
            POSTGRES_DB: 'tools_db',
          },
          networks: ['backend-net'],
          command: 'postgres -c max_connections=200',
        },
      },
      volumes: {
        pgdata: null,
      },
      networks: {
        'backend-net': {
          external: true,
        },
      },
    });
  });

  it('handles combined short flags (-dit), attached values (-p8080:80), sudo, and docker container run', () => {
    const cmd = 'sudo docker container run -dit -p8080:80 -eNODE_ENV=production ghcr.io/acme/web-api:2.1';
    const result = run(cmd);
    expect(result.error).toBeNull();
    expect(result.serviceName).toBe('web-api');

    const parsed = load(result.output) as Record<string, unknown>;
    expect(parsed).toEqual({
      services: {
        'web-api': {
          image: 'ghcr.io/acme/web-api:2.1',
          stdin_open: true,
          tty: true,
          ports: ['8080:80'],
          environment: {
            NODE_ENV: 'production',
          },
        },
      },
    });
  });

  it('distinguishes network_mode (host/none/bridge) from custom named networks', () => {
    const hostResult = run('docker run --network host nginx:alpine');
    const parsed = load(hostResult.output) as { services: { nginx: Record<string, unknown> } };
    expect(parsed.services.nginx.network_mode).toBe('host');
    expect(parsed.services.nginx.networks).toBeUndefined();
  });

  it('preserves quoting in complex shell commands using exec array syntax', () => {
    const cmd = `docker run alpine:3.20 sh -c 'echo "hello world" && sleep 10'`;
    const result = run(cmd);
    expect(result.error).toBeNull();
    const parsed = load(result.output) as { services: { alpine: { command: string[] } } };
    expect(parsed.services.alpine.command).toEqual(['sh', '-c', 'echo "hello world" && sleep 10']);
  });

  it('supports list-style environment variables, 4-space indentation, and legacy version header', () => {
    const result = run('docker run -e FOO=1 -e PASS_THROUGH redis:7', {
      indent: '4',
      envStyle: 'list',
      includeLegacyVersion: true,
    });
    expect(result.output).toContain('version: "3.8"');
    expect(result.output).toContain('    redis:\n        image: redis:7');
    const parsed = load(result.output) as {
      version: string;
      services: { redis: { environment: string[] } };
    };
    expect(parsed.version).toBe('3.8');
    expect(parsed.services.redis.environment).toEqual(['FOO=1', 'PASS_THROUGH']);
  });

  it('surfaces warnings for runtime-only flags like --rm without failing', () => {
    const result = run('docker run --rm -it ubuntu:24.04 bash');
    expect(result.error).toBeNull();
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/--rm/);
  });

  it.each([
    ['kubectl run nginx --image=nginx', /Expected a 'docker run' command/],
    ['docker build -t app .', /Expected 'docker run'/],
    ['docker run -d -p 8080:80', /Missing container image name/],
    ['docker run -p', /Flag '-p' requires a value/],
    ['docker run --name', /Flag '--name' requires a value/],
    ['docker run -e "UNTERMINATED nginx', /Unterminated double quote/],
  ])('reports clear error for %j', (badCmd, pattern) => {
    const result = run(badCmd);
    expect(result.output).toBe('');
    expect(result.error).toMatch(pattern);
  });

  it('handles backslash line continuations with CRLF in tokenizeDockerCommand', () => {
    const { tokens, error } = tokenizeDockerCommand('docker run \\\r\n  --name demo \\\r\n  nginx');
    expect(error).toBeNull();
    expect(tokens).toEqual(['docker', 'run', '--name', 'demo', 'nginx']);
  });
});
