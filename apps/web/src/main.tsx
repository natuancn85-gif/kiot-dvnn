import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { nativeRedirect } from './native/app-shell'
import { NativeGate } from './native/NativeGate'

if (!nativeRedirect())
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <NativeGate>
        <App />
      </NativeGate>
    </StrictMode>,
  )
