// Only errors in this class are safe to send across the API boundary.
export class RequestError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function requireInput(condition, message = '请检查请求内容', code = 'invalid_request', status = 400) {
  if (!condition) throw new RequestError(status, code, message)
}

export function text(value, limit = 120) {
  requireInput(
    typeof value === 'string' && value.length <= limit && value.trim() && !/[\u0000-\u001f]/u.test(value),
    '请检查文字长度和必填项',
  )
  return value.trim()
}

export function requireAccount(condition) {
  requireInput(condition, '请核对连接密钥', 'invalid_credentials', 401)
}
