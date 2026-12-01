import { hash, verify } from '@node-rs/argon2'

/** Mật khẩu băm argon2id (01-csdl-gd1 §1.3). */
export const hashPassword = (p: string): Promise<string> => hash(p)
export const verifyPassword = async (h: string, p: string): Promise<boolean> => {
  try {
    return await verify(h, p)
  } catch {
    return false
  }
}
