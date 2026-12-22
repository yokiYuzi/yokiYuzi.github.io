export function firebaseStore(database) {
  const ref = path => database.ref(path);
  return {
    async get(path) {return (await ref(path).get()).val();},
    async add(path,row) {return (await ref(path).push(row)).key;},
    async move(from,to,value) {
      const updates = {[from]:null};
      if (to) updates[to] = value;
      await ref('/').update(updates);
    },
    async change(path, apply) {
      // A transaction can first observe null even for an existing row.
      const target = ref(path);
      const result = await target.transaction(value => {
        const next = apply(value);
        // On a cache miss, sending a conditional null lets the SDK fetch and
        // retry against existing data. Never revive rows from stale reads.
        return value === null && next === undefined ? null : next;
      });
      return result.committed ? result.snapshot.val() : null;
    },
    async page(path,sort,cursor,size) {
      let query = ref(path).orderByChild(sort);
      if (cursor) query = query.endBefore(cursor.value,cursor.key);
      const result = await query.limitToLast(size).get();
      const rows = [];
      result.forEach(snapshot => { rows.push([snapshot.key,snapshot.val()]); });
      return rows.reverse();
    }
  };
}
