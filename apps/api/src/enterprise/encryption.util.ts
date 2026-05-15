import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "crypto";

// ============================================================
// 加密工具 — AES-256-GCM 加密/解密
// ============================================================
// 用于保护 LLM API Key、SSO Client Secret 等敏感数据。
// 存储格式: base64(iv):base64(authTag):base64(ciphertext)

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // 96 bits
const KEY_LENGTH = 32; // 256 bits
const SALT = process.env.SHIPGUARD_ENCRYPTION_SALT ?? "shipguard-salt-fallback-dev-only";

if (!process.env.SHIPGUARD_ENCRYPTION_SALT) {
  console.warn("[ShipGuard] WARNING: SHIPGUARD_ENCRYPTION_SALT not set. Using fallback salt. Set this in production!");
}

/** 从环境变量派生 AES-256 密钥 */
function getEncryptionKey(): Buffer | null {
  const keySecret =
    process.env.SHIPGUARD_ENCRYPTION_KEY || process.env.LLM_ENCRYPTION_KEY;
  if (!keySecret) return null;
  return scryptSync(keySecret, SALT, KEY_LENGTH);
}

/**
 * 加密明文值。
 * - 若未设置加密密钥，回退到 base64 编码（仅限开发环境，打印警告）
 * - 否则使用 AES-256-GCM 加密
 * @param plaintext 待加密的明文
 * @returns 加密后的字符串
 */
export function encryptValue(plaintext: string): string {
  const key = getEncryptionKey();
  if (!key) {
    console.warn(
      "[SECURITY] 未设置 SHIPGUARD_ENCRYPTION_KEY，使用 base64 编码（仅限开发环境）"
    );
    return Buffer.from(plaintext).toString("base64");
  }
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * 解密密文。
 * 向后兼容：同时支持旧版 base64 格式和新的 AES-256-GCM 格式。
 * - 若未设置加密密钥，回退到 base64 解码（仅限开发环境）
 * - 若密文格式为 "iv:tag:data"（3 段冒号分隔），使用 AES-256-CGM 解密
 * - 否则视为旧版 base64 格式
 * @param ciphertext 加密字符串
 * @returns 解密后的明文
 */
export function decryptValue(ciphertext: string): string {
  const key = getEncryptionKey();
  if (!key) {
    try {
      return Buffer.from(ciphertext, "base64").toString("utf8");
    } catch {
      return ciphertext;
    }
  }

  // 检测格式：新版 AES-GCM 格式为三段冒号分隔
  const parts = ciphertext.split(":");
  if (parts.length === 3) {
    const [ivB64, tagB64, dataB64] = parts;
    try {
      const iv = Buffer.from(ivB64, "base64");
      const tag = Buffer.from(tagB64, "base64");
      const data = Buffer.from(dataB64, "base64");
      const decipher = createDecipheriv(ALGORITHM, getEncryptionKey()!, iv);
      decipher.setAuthTag(tag);
      return decipher.update(data, undefined, "utf8") + decipher.final("utf8");
    } catch {
      // AES 解密失败，尝试兼容旧格式（可能是旧版 base64 数据中包含冒号的情况）
    }
  }

  // 回退到旧版 base64 解码
  try {
    return Buffer.from(ciphertext, "base64").toString("utf8");
  } catch {
    return ciphertext;
  }
}
