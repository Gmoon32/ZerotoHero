// Must stay first: injects window.quizletApi before App -> packages/ui/src/api.ts
// evaluates its module-level `api` singleton.
import './mobileBridge'
import './mobileSpeech'
import React from 'react'
import { createRoot } from 'react-dom/client'
// Wrapper tối thiểu — tái sử dụng y hệt packages/ui, không copy code
// NOTE: đường dẫn đúng là ../../../packages/ui/... (từ apps/mobile/src lên root)
// Spec ghi '../../packages/...' nhưng thiếu 1 cấp khi file nằm trong src/
import App from '../../../packages/ui/src/App'
import './index.css'
// Desktop imports this full visual system in packages/ui/src/main.tsx.
// The mobile shell must import the same files or the workspace/study CSS is absent.
import '../../../packages/ui/src/fonts.css'
import '../../../packages/ui/src/workspace.css'
import '../../../packages/ui/src/study.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

createRoot(root).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
