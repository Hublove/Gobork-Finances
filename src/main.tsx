import { MotionConfig } from 'motion/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { App } from './App.tsx'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <App />
      <Toaster position="top-center" toastOptions={{ style: { background: 'var(--ink)', color: 'var(--page)', border: 'none', fontFamily: 'inherit', pointerEvents: 'auto' }, actionButtonStyle: { background: 'var(--page)', color: 'var(--ink)', height: 32, padding: '0 12px', fontWeight: 600 } }} />
    </MotionConfig>
  </StrictMode>,
)
