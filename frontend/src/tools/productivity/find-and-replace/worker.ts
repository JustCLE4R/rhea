/// Web Worker for regex-mode Find & Replace so catastrophic backtracking can be terminated cleanly.
import { runFindAndReplace, type FindReplaceRequest, type FindReplaceResult } from './logic';

export interface FindReplaceWorkerRequest {
  id: number;
  request: FindReplaceRequest;
}

export interface FindReplaceWorkerResponse {
  id: number;
  result: FindReplaceResult;
}

self.onmessage = (event: MessageEvent<FindReplaceWorkerRequest>) => {
  const { id, request } = event.data;
  const response: FindReplaceWorkerResponse = {
    id,
    result: runFindAndReplace(request),
  };
  self.postMessage(response);
};
