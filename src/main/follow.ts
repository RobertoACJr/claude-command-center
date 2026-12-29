import type { Demand, Project } from '../shared/types'
import { isOnBranch } from '../shared/order'

/**
 * A jornada segue a branch: quando você troca de branch num projeto e a branch nova é de uma demanda,
 * a jornada passa a contar para ela. Se a jornada parou por inatividade (ou ausência) e você volta a mexer
 * no PC, ela volta a contar para a última demanda em foco. Parou à mão: só volta na próxima troca de branch.
 */
export class BranchFollower {
  private last = new Map<string, string | null>()
  private focus: string | null = null
  /** A última jornada foi iniciada por aqui (e não parada por você)? */
  private ours = false

  constructor(
    private deps: {
      branchOf: (p: Project) => Promise<string | null>
      projects: () => Project[]
      demands: () => Demand[]
      active: () => string | null
      start: (d: Demand) => void
    }
  ) {}

  /** Você parou a jornada à mão: não recomeça sozinho até a próxima troca de branch */
  stoppedByUser(): void {
    this.ours = false
  }

  /** Chamar a cada minuto. canCount = online e mexendo no PC */
  async tick(canCount: boolean): Promise<{ started?: Demand; changed?: { project: Project; demand: Demand } }> {
    let changed: { project: Project; demand: Demand } | undefined
    for (const p of this.deps.projects()) {
      const b = await this.deps.branchOf(p).catch(() => null)
      const before = this.last.get(p.id)
      this.last.set(p.id, b)
      if (before === undefined || before === b) continue
      const d = this.deps.demands().find((x) => x.projectId === p.id && !x.archived && x.status !== 'feita' && isOnBranch(x, b))
      if (d) {
        this.focus = d.id
        changed = { project: p, demand: d }
      }
    }
    const out: { started?: Demand; changed?: typeof changed } = { changed }
    if (!canCount || !this.focus) return out
    const d = this.deps.demands().find((x) => x.id === this.focus && !x.archived && x.status !== 'feita')
    if (!d) return out
    const act = this.deps.active()
    // Trocou de branch: passa a contar para a nova. Sem jornada e a última era nossa: volta a contar
    if ((changed && act !== d.id) || (!act && this.ours)) {
      this.deps.start(d)
      this.ours = true
      out.started = d
    }
    return out
  }
}
