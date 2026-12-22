/** The two ways out of the browser. The dev mock replaces them; nothing else talks to the network. */
export interface Wire {
  onopen: ((e: Event) => void) | null;
  onmessage: ((e: MessageEvent) => void) | null;
  onclose: ((e: CloseEvent) => void) | null;
  send(data: string): void;
  close(): void;
}

/** Without a limit, a request the network swallowed would hang for minutes. */
const REQUEST_TIMEOUT = 8000;

export const backend = {
  request: (path: string, init?: RequestInit): Promise<Response> =>
    fetch(path, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(REQUEST_TIMEOUT), ...init }),
  open: (path: string): Wire =>
    new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`),
};
