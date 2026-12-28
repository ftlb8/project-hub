// The database returns at most 1000 rows a call and says nothing about the rest. Any list that grows with time or with quotes is read
// with this, page by page, in a fixed order so that no row is skipped or read twice. make() builds the same request again for each page;
// order must tell every row apart (rows that are equal in all of these columns must be equal altogether).
const PAGE = 1000;
window.Hub.readAll = async function readAll(make, order) {
  const out = [];
  for (let at = 0; ; at += PAGE) {
    let q = make(); for (const c of order) q = q.order(c);
    const { data, error } = await q.range(at, at + PAGE - 1); if (error) return { data: null, error };
    out.push(...(data || [])); if ((data || []).length < PAGE) return { data: out, error: null };
  }
};
