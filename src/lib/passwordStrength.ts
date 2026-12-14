/**
 * Quy tắc mật khẩu mạnh dùng chung cho kích hoạt tài khoản & đổi mật khẩu.
 */

export interface PasswordRule {
  id: 'length' | 'upper' | 'lower' | 'digit' | 'special';
  label: string;
  test: (pw: string) => boolean;
}

export const PASSWORD_MIN_LENGTH = 8;

export const PASSWORD_RULES: PasswordRule[] = [
  {
    id: 'length',
    label: `Tối thiểu ${PASSWORD_MIN_LENGTH} ký tự`,
    test: (pw) => pw.length >= PASSWORD_MIN_LENGTH,
  },
  {
    id: 'upper',
    label: 'Ít nhất 1 chữ hoa (A–Z)',
    test: (pw) => /[A-Z]/.test(pw),
  },
  {
    id: 'lower',
    label: 'Ít nhất 1 chữ thường (a–z)',
    test: (pw) => /[a-z]/.test(pw),
  },
  {
    id: 'digit',
    label: 'Ít nhất 1 chữ số (0–9)',
    test: (pw) => /[0-9]/.test(pw),
  },
  {
    id: 'special',
    label: 'Ít nhất 1 ký tự đặc biệt (@ # $ % ! & * …)',
    // Bất kỳ ký tự nào không phải chữ cái, chữ số hoặc khoảng trắng
    test: (pw) => /[^\p{L}\p{N}\s]/u.test(pw),
  },
];

export function checkPasswordRules(pw: string) {
  return PASSWORD_RULES.map((rule) => ({ ...rule, passed: rule.test(pw) }));
}

export function isStrongPassword(pw: string): boolean {
  return PASSWORD_RULES.every((rule) => rule.test(pw));
}

/** Trả về thông báo lỗi liệt kê các điều kiện còn thiếu, hoặc '' nếu đạt. */
export function getPasswordStrengthError(pw: string): string {
  const missing = PASSWORD_RULES.filter((rule) => !rule.test(pw)).map((r) => r.label.charAt(0).toLowerCase() + r.label.slice(1));
  if (missing.length === 0) return '';
  return `Mật khẩu chưa đủ mạnh. Còn thiếu: ${missing.join('; ')}.`;
}
