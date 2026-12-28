import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Uninstaller } from './Uninstaller'
import '../index.css'
import './installer.css'

if (!import.meta.env.DEV) addEventListener('contextmenu', (e) => e.preventDefault())
createRoot(document.getElementById('root')!).render(<StrictMode><Uninstaller /></StrictMode>)
