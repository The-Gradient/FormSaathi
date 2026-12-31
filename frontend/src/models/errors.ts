/** An error whose message is written for the person using the site. */
export class UserError extends Error {
  readonly userFacing = true;
}

export function toUserMessage(error: unknown): string {
  if (error instanceof UserError) return error.message;
  return "Something went wrong while processing this file. Try again, or try a smaller file.";
}
