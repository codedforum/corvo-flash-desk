export class UpstreamApiError extends Error {
  readonly status: number;
  readonly source: string;

  constructor(source: string, status: number, message: string) {
    super(message);
    this.source = source;
    this.status = status;
  }
}
