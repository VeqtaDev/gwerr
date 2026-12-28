import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Installer } from './Installer'
import '../index.css'
import './installer.css'

if (!import.meta.env.DEV) addEventListener('contextmenu', (e) => e.preventDefault())
createRoot(document.getElementById('root')!).render(<StrictMode><Installer /></StrictMode>)
