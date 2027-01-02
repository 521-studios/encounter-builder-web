import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { guardUnload } from './store/store.js'
import '@521studios/pfsrd2-display/style.css'
import '@521studios/access/style.css'
import './styles.css'

guardUnload()
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
