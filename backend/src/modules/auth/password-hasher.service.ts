import { Injectable } from "@nestjs/common";
import * as argon2 from "argon2";

@Injectable()
export class PasswordHasherService {
  private readonly options = {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
    hashLength: 32,
  };

  async hash(plaintext: string): Promise<string> {
    if (typeof plaintext !== "string" || plaintext.length === 0) {
      throw new TypeError("Password must be a non-empty string.");
    }
    return argon2.hash(plaintext, this.options);
  }

  async verify(encodedHash: string, candidate: string): Promise<boolean> {
    if (!encodedHash || !candidate) return false;
    try {
      return await argon2.verify(encodedHash, candidate, { type: argon2.argon2id });
    } catch {
      return false;
    }
  }

  needsRehash(encodedHash: string): boolean {
    // Parse Argon2's encoded cost parameters because the upstream TypeScript
    // declaration exposes only the optional secret in needsRehash options.
    const parameters = encodedHash.split("$")[3];
    const match = parameters?.match(/^m=(\\d+),t=(\\d+),p=(\\d+)$/);
    if (!match) return true;
    return Number(match[1]) !== this.options.memoryCost
      || Number(match[2]) !== this.options.timeCost
      || Number(match[3]) !== this.options.parallelism;
  }
}
