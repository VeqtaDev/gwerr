/** Une étagère durable dans le navigateur (IndexedDB) : grosses sessions, sons importés, projets récents. Sans elle, tout marche, mais rien n'y reste. */
let opening: Promise<IDBDatabase> | null = null
const base = () =>
  (opening ??= new Promise<IDBDatabase>((done, fail) => {
    if (typeof indexedDB === 'undefined') return fail(new Error('pas d’étagère'))
    const r = indexedDB.open('gwerr', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('tout')
    r.onsuccess = () => done(r.result)
    r.onerror = () => fail(r.error)
  }).catch((e) => { opening = null; throw e }))

async function run<T>(mode: IDBTransactionMode, ask: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const t = (await base()).transaction('tout', mode)
  const r = ask(t.objectStore('tout'))
  // Écrit pour de bon seulement quand la transaction est finie : c'est là que le manque de place se voit.
  return new Promise((done, fail) => { t.oncomplete = () => done(r.result); t.onerror = t.onabort = () => fail(t.error ?? r.error) })
}
export const shelf = {
  get: <T>(key: string) => run('readonly', (s) => s.get(key) as IDBRequest<T | undefined>),
  put: (key: string, value: unknown) => run('readwrite', (s) => s.put(value, key)),
  drop: (key: string) => run('readwrite', (s) => s.delete(key)),
  keys: (prefix: string) => run('readonly', (s) => s.getAllKeys(IDBKeyRange.bound(prefix, `${prefix}\uffff`)) as IDBRequest<string[]>),
}
