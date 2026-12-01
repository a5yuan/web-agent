// 检查 .env 里的值是否被误存成占位符（只打印长度和是否为占位符，不打印值）
require('dotenv').config();
const keys = ['KB_ADMIN_PASSWORD', 'KB_MEMBER_PASSWORD', 'wrong_password_123', 'SD_PASSWORD'];
for (const k of keys) {
  const v = process.env[k] ?? '';
  const isPlaceholder = /\{\{.*\}\}/.test(v);
  console.log(`${k}: len=${v.length} placeholder=${isPlaceholder}`);
}
