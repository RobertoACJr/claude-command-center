import { useEffect, useState } from 'react'
import { LOGO_CORE_OFF, LOGO_CORE_ON, LOGO_RINGS, LOGO_TILE } from './logoLayers'

/**
 * Logo da Hélice: três hélices entrelaçadas (azul, roxa, lavanda) em volta do >_, a mesma arte do ícone.
 * Vigia ligada: o >_ vira brasa (âmbar) e ilumina as hélices por dentro.
 * Cada modo acende a sua cor: Online = as três; Ausente = a azul; Por perto = a lavanda.
 * Trabalhando (fila, Vigia, demanda): só as hélices giram; o fundo e o >_ ficam parados.
 * Ao parar, a volta em andamento termina: elas param exatamente onde começaram (sem pulo).
 */
export type HelixTone = 'online' | 'away' | 'perto'

export function HelixLogo({
  size = 36,
  tone = 'online',
  spin = false,
  hover: outerHover,
  watch = false,
  bare = false
}: {
  /** Só as hélices, sem o círculo escuro */
  bare?: boolean
  /** Vigia ligada: o >_ acende em âmbar */
  watch?: boolean
  size?: number
  tone?: HelixTone
  spin?: boolean
  /** Hover controlado por fora (ex: o mouse no nome ao lado também gira) */
  hover?: boolean
}) {
  // Gira trabalhando (`spin`) ou com o mouse em cima; ao parar, termina a volta (para na mesma posição)
  const [ownHover, setHover] = useState(false)
  const hover = outerHover ?? ownHover
  const want = spin || hover
  const [turning, setTurning] = useState(spin)
  // Só do mouse: volta mais rápida. A velocidade é escolhida ao começar, para não dar tranco no meio.
  const [fast, setFast] = useState(false)
  useEffect(() => {
    if (want && !turning) {
      setFast(!spin)
      setTurning(true)
    }
  }, [want, turning, spin])
  const layer = 'pointer-events-none absolute inset-0 h-full w-full select-none'
  return (
    <span
      role="img"
      aria-label="Hélice"
      className={'relative inline-block shrink-0 transition-transform duration-300' + (hover ? ' scale-105' : '')}
      style={{ width: size, height: size }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {!bare && <img src={LOGO_TILE} alt="" draggable={false} className={layer} />}
      <img
        src={LOGO_RINGS[tone]}
        alt=""
        draggable={false}
        className={layer + (turning ? (fast ? ' animate-[spin_1.2s_ease-in-out_infinite]' : ' animate-[spin_2.4s_linear_infinite]') : '')}
        onAnimationIteration={() => {
          if (!want) setTurning(false)
          else if (fast && spin) setFast(false)
        }}
      />
      {/* O centro fica parado: >_ lavanda; com a Vigia ligada ele acende em âmbar e ilumina as hélices */}
      <img src={LOGO_CORE_OFF} alt="" draggable={false} className={layer} />
      <img src={LOGO_CORE_ON} alt="" draggable={false} className={layer + ' transition-opacity duration-700' + (watch ? '' : ' opacity-0')} />
    </span>
  )
}
