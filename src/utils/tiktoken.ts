import { get_encoding } from "tiktoken";

let encoder: ReturnType<typeof get_encoding> | null = null;

export function getSharedEncoder(): ReturnType<typeof get_encoding> {
  if (!encoder) {
    encoder = get_encoding("cl100k_base");
  }
  return encoder;
}
