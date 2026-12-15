export class AiError extends Error {
  constructor(
    message: string,
    public status = 500,
    public code = "ai_error",
  ) {
    super(message);
  }
}
