import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { reviveLarge } from './project/store'
import { Safety } from './views/Dialogs'
import './index.css'

// L'apparence suit Windows, sans réglage à part (HIG, Dark Mode).
const dark = window.matchMedia('(prefers-color-scheme: dark)')
const follow = () => document.documentElement.classList.toggle('dark', dark.matches)
dark.addEventListener('change', follow)
follow()

void reviveLarge().then(() => createRoot(document.getElementById('root')!).render(<StrictMode><Safety><App /></Safety></StrictMode>))
