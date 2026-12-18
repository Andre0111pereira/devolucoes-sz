import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './styles.css'

// Tela escura / clara: escolha salva neste computador (aplicada antes de desenhar, sem piscar branco)
try { if (localStorage.getItem('sz_tema') === 'escuro') document.documentElement.dataset.tema = 'escuro' } catch {}

createRoot(document.getElementById('root')).render(<App />)
