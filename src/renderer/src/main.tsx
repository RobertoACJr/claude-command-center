import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { TooltipLayer } from './components/TooltipLayer'
import { MiniWindow } from './components/MiniWindow'

// Textos de ajuda das caixas: ligados/desligados pelo "?" da demanda (vale para o app todo)
try {
  document.body.classList.toggle('hints-on', localStorage.getItem('helice.hints') === '1')
} catch {
  /* sem localStorage */
}

// A mesma página serve a janela flutuante (#mini=<demanda>)
const mini = location.hash.startsWith('#mini')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {mini ? <MiniWindow /> : <App />}
    <TooltipLayer />
  </StrictMode>
)
