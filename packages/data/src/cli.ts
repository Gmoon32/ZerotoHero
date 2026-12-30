import { performStandaloneLogin, checkStandaloneLoginStatus, getDefaultSessionFilePath } from './auth/standaloneLogin.js'

async function main() {
  const args = process.argv.slice(2)
  const command = args[0] || 'login'

  if (command === 'login') {
    console.log('====================================================')
    console.log('🚀 KHỞI ĐỘNG MODULE ĐĂNG NHẬP ĐỘC LẬP (PLAYWRIGHT CHROME)')
    console.log('👉 Không phụ thuộc Electron, tắt toàn bộ bot detection')
    console.log('👉 Cho phép full JS, popups, bypass CSP & permissions')
    console.log('====================================================')

    const result = await performStandaloneLogin()
    if (result.loggedIn) {
      console.log('✅ ĐĂNG NHẬP THÀNH CÔNG!')
      console.log('User info:', result.user)
    } else {
      console.log('❌ Đăng nhập thất bại hoặc bị hủy:', result.error)
    }
  } else if (command === 'status') {
    const status = await checkStandaloneLoginStatus()
    console.log('📊 Trạng thái đăng nhập hiện tại:', status)
    console.log('📁 File session:', getDefaultSessionFilePath())
  } else {
    console.log(`Lệnh không được nhận diện: ${command}`)
    console.log('Cách dùng: pnpm login | pnpm login status')
  }
}

main().catch((err) => {
  console.error('Lỗi thực thi:', err)
  process.exit(1)
})
