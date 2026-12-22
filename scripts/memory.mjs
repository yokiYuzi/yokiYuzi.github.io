// Isolated development adapter. Never included in the Functions or Pages artifacts.
export function memoryStore() {
  const state = {};
  let sequence = 0;
  function get(path) { return path.split('/').reduce((data,key) => data?.[key],state) ?? null; }
  function set(path,value) {
    const keys = path.split('/');
    const key = keys.pop();
    const data = keys.reduce((data,k) => data[k] ??= {},state);
    if (value == null) delete data[key];
    else data[key] = structuredClone(value);
  }
  return {
    async get(path) {return structuredClone(get(path));},
    async add(path,row) {
      const key = 'local' + String(++sequence).padStart(8,'0');
      set(path + '/' + key,row);
      return key;
    },
    async move(from,to,value) {
      if (to) set(to,value);
      set(from,null);
    },
    async change(path,apply) {
      const value = apply(structuredClone(get(path)));
      if (value !== undefined) set(path,value);
      return value ?? null;
    },
    async page(path,sort,cursor,size) {
      return Object.entries(get(path) || {}).filter(([id,row]) => !cursor ||
        row[sort] < cursor.value || (row[sort] === cursor.value && id < cursor.key))
        .sort(([a,x],[b,y]) => y[sort] - x[sort] || b.localeCompare(a)).slice(0,size);
    }
  };
}
