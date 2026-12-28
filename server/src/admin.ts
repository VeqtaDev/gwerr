/** Les gestes de l'administrateur : `docker compose exec gwerr node src/admin.ts …` */
import { join } from 'node:path'
import { dropFiles } from './app.ts'
import { openBase, type Base } from './db.ts'

/** Efface une personne. Ce que d'autres ont acheté leur reste, sans son nom. */
export function forget(db: Base, files: string, email: string) {
  const p = db.prepare('select id from people where email = ?').get(email.trim().toLowerCase()) as { id: string } | undefined
  if (!p) return false
  const mine = db.prepare('select id, exists (select 1 from purchases where work = works.id) as sold from works where author = ?').all(p.id) as { id: string; sold: number }[]
  db.exec('begin immediate')
  try {
    for (const w of mine) {
      if (w.sold) db.prepare("update works set status = 'removed', description = '' where id = ? and status <> 'banned'").run(w.id)
      else db.prepare('delete from works where id = ?').run(w.id)
    }
    for (const t of ['sessions', 'sellers', 'downloads', 'reports']) db.prepare(`delete from ${t} where person = ?`).run(p.id)
    db.prepare('delete from codes where email = ?').run(email.trim().toLowerCase())
    db.prepare('update people set email = null, name = null, name_key = null where id = ?').run(p.id)
    db.exec('commit')
  } catch (e) {
    db.exec('rollback')
    throw e
  }
  for (const w of mine) if (!w.sold) dropFiles({ files }, w.id)
  return true
}

if (import.meta.main) {
  const data = process.env.DATA?.trim() || '/data'
  const db = openBase(join(data, 'gwerr.db'))
  const [what, value] = process.argv.slice(2)
  const status = (to: string, from: string) => (db.prepare('update works set status = ? where id = ? and status <> ?').run(to, value ?? '', from).changes ? 'Fait.' : 'Aucun projet avec ce numéro.')
  if (what === 'signalements') {
    const rows = db.prepare(`select w.id as projet, w.title as titre, p.name as auteur, w.status as etat, count(*) as fois, group_concat(r.reason, ' | ') as motifs
      from reports r join works w on w.id = r.work join people p on p.id = w.author where w.status = 'live' group by w.id order by fois desc, max(r.created) desc limit 100`).all()
    console.log(rows.length ? rows : 'Aucun signalement en attente.')
  } else if (what === 'bannir' && value) console.log(status('banned', 'banned'))
  else if (what === 'remettre' && value) console.log(status('live', 'draft'))
  else if (what === 'effacer' && value) console.log(forget(db, join(data, 'projets'), value) ? 'Compte effacé.' : 'Aucun compte avec cette adresse.')
  else if (what === 'chiffres') console.log(db.prepare(`select (select count(*) from people where email is not null) as comptes, (select count(*) from works where status = 'live') as projets, (select count(*) from purchases) as achats, (select coalesce(sum(bytes), 0) / 1000000 from works) as mo`).get())
  else console.log('signalements | bannir <projet> | remettre <projet> | effacer <e-mail> | chiffres')
  db.close()
}
