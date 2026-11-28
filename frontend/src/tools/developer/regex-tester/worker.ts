/// Web Worker: runs user regexes off the main thread so catastrophic backtracking
/// can be stopped by terminating the worker (see RUN_TIMEOUT_MS in logic.ts).
import { runRegex, type RegexRequest, type RegexResult } from './logic';

export interface WorkerRequest {
  id: number;
  request: RegexRequest;
}

export interface WorkerResponse {
  id: number;
  result: RegexResult;
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, request } = event.data;
  const response: WorkerResponse = { id, result: runRegex(request) };
  self.postMessage(response);
};
