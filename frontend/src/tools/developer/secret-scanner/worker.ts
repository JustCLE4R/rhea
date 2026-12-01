/// Web Worker running the secret scan so large or adversarial input can never freeze the page;
/// the UI terminates and recreates it if a scan exceeds the time limit.
import { type ScanResult, scanSecrets } from './logic';

export interface ScanRequest {
  id: number;
  text: string;
}

export interface ScanResponse {
  id: number;
  result: ScanResult;
}

self.onmessage = (event: MessageEvent<ScanRequest>) => {
  const { id, text } = event.data;
  const response: ScanResponse = { id, result: scanSecrets(text) };
  self.postMessage(response);
};
