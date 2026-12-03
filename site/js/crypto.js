/*
 * Funções de hash usadas pelo simulador.
 * - keccak256: o mesmo hash usado pelo app para o issuanceId (keccak256(txid)) e o textHash da frase.
 * - sha256 / hmacSha256: Web Crypto do navegador (trilha de auditoria e assinatura do webhook DEMO).
 */
(function (global) {
  "use strict";

  const MASK = (1n << 64n) - 1n;
  const RC = [
    0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
    0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
    0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
    0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
    0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
    0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
  ];
  // Deslocamentos de rotação, índice x + 5y.
  const ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];

  function rotl(v, n) {
    if (n === 0) return v;
    const b = BigInt(n);
    return ((v << b) | (v >> (64n - b))) & MASK;
  }

  function keccakF(A) {
    const C = new Array(5);
    const B = new Array(25);
    for (let round = 0; round < 24; round++) {
      for (let x = 0; x < 5; x++) C[x] = A[x] ^ A[x + 5] ^ A[x + 10] ^ A[x + 15] ^ A[x + 20];
      for (let x = 0; x < 5; x++) {
        const D = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1);
        for (let y = 0; y < 25; y += 5) A[x + y] ^= D;
      }
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(A[x + 5 * y], ROT[x + 5 * y]);
        }
      }
      for (let y = 0; y < 25; y += 5) {
        for (let x = 0; x < 5; x++) {
          A[x + y] = B[x + y] ^ (~B[((x + 1) % 5) + y] & MASK & B[((x + 2) % 5) + y]);
        }
      }
      A[0] ^= RC[round];
    }
  }

  /** keccak256 (padding original do Keccak, como no Ethereum). Recebe string (UTF-8) ou Uint8Array. */
  function keccak256(input) {
    const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
    const rate = 136;
    const padLen = rate - (bytes.length % rate);
    const msg = new Uint8Array(bytes.length + padLen);
    msg.set(bytes);
    msg[bytes.length] |= 0x01;
    msg[msg.length - 1] |= 0x80;

    const A = new Array(25).fill(0n);
    for (let off = 0; off < msg.length; off += rate) {
      for (let i = 0; i < rate / 8; i++) {
        let lane = 0n;
        for (let b = 7; b >= 0; b--) lane = (lane << 8n) | BigInt(msg[off + i * 8 + b]);
        A[i] ^= lane;
      }
      keccakF(A);
    }
    let hex = "";
    for (let i = 0; i < 4; i++) {
      let lane = A[i];
      for (let b = 0; b < 8; b++) {
        hex += Number(lane & 0xffn).toString(16).padStart(2, "0");
        lane >>= 8n;
      }
    }
    return "0x" + hex;
  }

  const toHex = (buf) =>
    Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

  async function sha256(text) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return toHex(digest);
  }

  async function hmacSha256(secret, text) {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
    return toHex(sig);
  }

  function randomHex(bytes) {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return toHex(arr);
  }

  function randomAlnum(len) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    return Array.from(arr, (n) => chars[n % chars.length]).join("");
  }

  global.CPCrypto = { keccak256, sha256, hmacSha256, randomHex, randomAlnum };
  if (typeof module !== "undefined") module.exports = global.CPCrypto;
})(typeof window !== "undefined" ? window : globalThis);
