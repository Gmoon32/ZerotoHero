import './nativeBridge'
import { createRoot } from 'react-dom/client'
import App from './App'
import './globals.css'
import './fonts.css'
import './workspace.css'
import './study.css'

createRoot(document.getElementById('root')!).render(<App />)
