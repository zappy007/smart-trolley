import * as XLSX from 'xlsx';
import { all, one } from './db.ts';
import { notify } from './bus.ts';
import { num, who } from './util.ts';

const STATUSES = ['available', 'kitting', 'in_transit', 'in_use', 'returning', 'ng', 'acceptance', 'maintenance', 'hold', 'inactive'];
const TEMPLATES: Record<string, string[][]> = {
  assets: [['id', 'type', 'subtype', 'area', 'capacity', 'max_load_kg', 'tag', 'model', 'supplier', 'cost_centre', 'purchase_date', 'pm_interval_days', 'status', 'active'], ['TR-1001', 'trolley', 'Kitting', 'STORES', '12', '150', 'E200-3412-1001', 'TR-150', 'Linde', 'CC-100', '2026-01-15', '30', 'available', 'yes']],
  products: [['part_no', 'name', 'category', 'units_per_container'], ['P-5001', 'Bracket', 'Sub-assembly', '12']],
  areas: [['id', 'name', 'kind', 'min_stock'], ['PACKING', 'Packing', 'area', '8']],
};
const norm = (r: any) => Object.fromEntries(Object.entries(r).map(([k, v]) => [String(k).trim().toLowerCase().replace(/[\s-]+/g, '_'), typeof v === 'string' ? v.trim() : v]));
const yes = (v: any) => !['no', 'false', '0', 'n', 'inactive'].includes(String(v ?? 'yes').toLowerCase());
const iso = (v: any) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);

export function uploadRoutes(app: any, db: any) {
  app.get('/api/templates/:dataset', async (req: any, reply: any) => {
    const t = TEMPLATES[req.params.dataset]; if (!t) return reply.code(404).send({ error: 'Unknown dataset' });
    return reply.header('content-disposition', `attachment; filename="template-${req.params.dataset}.csv"`).type('text/csv').send(t.map((r) => r.join(',')).join('\n') + '\n');
  });
  app.post('/api/upload/:dataset', async (req: any, reply: any) => {
    const ds = req.params.dataset; if (!TEMPLATES[ds]) return reply.code(404).send({ error: 'Unknown dataset' });
    const file = await req.file(); if (!file) return reply.code(422).send({ error: 'Attach a .csv or .xlsx file' });
    let rows: any[];
    try { const wb = XLSX.read(await file.toBuffer(), { type: 'buffer', cellDates: true }); rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' }).map(norm); }
    catch { return reply.code(422).send({ error: 'Could not read the file. Use .csv or .xlsx' }); }
    if (!rows.length) return reply.code(422).send({ error: 'The file has no data rows' });
    if (rows.length > 20000) return reply.code(413).send({ error: 'Maximum 20 000 rows per file. Split the file' });
    const errors: { row: number; error: string }[] = []; let created = 0, updated = 0;
    const areas = new Set((await all(db, 'SELECT id FROM areas')).map((a) => a.id));
    const next: Record<string, number> = {};
    for (const p of ['TR', 'BN']) next[p] = (await one(db, `SELECT coalesce(max(substring(id from '[0-9]+$')::int),0) n FROM assets WHERE id LIKE $1`, [p + '-%'])).n;
    for (const [i, r] of rows.entries()) {
      const rowNo = i + 2;
      try {
        if (ds === 'assets') {
          const type = String(r.type).toLowerCase(); if (!['trolley', 'bin'].includes(type)) throw new Error('type must be trolley or bin');
          if (!r.subtype) throw new Error('subtype is required'); if (!(num(r.capacity) > 0)) throw new Error('capacity must be a number above 0');
          const area = String(r.area || r.area_id || 'STORES').toUpperCase(); if (!areas.has(area)) throw new Error(`unknown area “${area}” (import areas first)`);
          const status = r.status ? String(r.status).toLowerCase() : 'available'; if (!STATUSES.includes(status)) throw new Error(`unknown status “${r.status}”`);
          const pre = type === 'bin' ? 'BN' : 'TR', id = String(r.id || `${pre}-${String(++next[pre]).padStart(4, '0')}`).toUpperCase(), active = yes(r.active) && status !== 'inactive';
          const ex = await one(db, 'SELECT 1 x FROM assets WHERE id=$1', [id]);
          await db.query(`INSERT INTO assets(id,type,subtype,status,area_id,capacity,max_load_kg,tag,model,supplier,cost_centre,purchase_date,pm_interval_days,active,next_pm_at,last_pm_at)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::int,$14, now()+make_interval(days => $13::int), now())
            ON CONFLICT (id) DO UPDATE SET subtype=$3, area_id=$5, capacity=$6, max_load_kg=$7, tag=$8, model=$9, supplier=$10, cost_centre=$11, purchase_date=$12, pm_interval_days=$13::int, active=$14, updated_at=now()`,
            [id, type, r.subtype, active ? status : 'inactive', area, num(r.capacity), r.max_load_kg === '' ? null : num(r.max_load_kg), r.tag || `E200-${id.replace(/\D/g, '')}-${Date.now() % 10000}`, r.model || null, r.supplier || null, r.cost_centre || null, iso(r.purchase_date), num(r.pm_interval_days, 30), active]);
          ex ? updated++ : created++;
        } else if (ds === 'products') {
          if (!r.part_no || !r.name) throw new Error('part_no and name are required');
          const ex = await one(db, 'SELECT 1 x FROM products WHERE part_no=$1', [r.part_no]);
          await db.query(`INSERT INTO products(part_no,name,category,units_per_container) VALUES($1,$2,$3,$4) ON CONFLICT (part_no) DO UPDATE SET name=$2, category=$3, units_per_container=$4`, [String(r.part_no), r.name, r.category || 'Sub-assembly', num(r.units_per_container, 12)]);
          ex ? updated++ : created++;
        } else {
          if (!r.id || !r.name) throw new Error('id and name are required'); const id = String(r.id).toUpperCase();
          const ex = await one(db, 'SELECT 1 x FROM areas WHERE id=$1', [id]);
          await db.query(`INSERT INTO areas(id,name,kind,min_stock,sort) VALUES($1,$2,$3,$4,50) ON CONFLICT (id) DO UPDATE SET name=$2, kind=$3, min_stock=$4`, [id, r.name, r.kind || 'area', num(r.min_stock, 0)]);
          areas.add(id); ex ? updated++ : created++;
        }
      } catch (e: any) { errors.push({ row: rowNo, error: /duplicate key|unique/i.test(e.message) ? 'duplicate RFID tag already used by another asset' : e.message }); }
    }
    await db.query('INSERT INTO uploads(dataset,filename,by_user,rows_total,rows_ok,rows_failed,errors) VALUES($1,$2,$3,$4,$5,$6,$7)', [ds, file.filename, who(req), rows.length, created + updated, errors.length, JSON.stringify(errors.slice(0, 50))]);
    if (created + updated) { if (ds === 'areas') await db.query(`INSERT INTO routes(from_area,to_area,allowed,needs_approval,travel_min) SELECT f.id,t.id,TRUE,t.kind='external',20 FROM areas f,areas t WHERE f.id<>t.id AND f.kind<>'external' ON CONFLICT DO NOTHING`); notify(['assets']); }
    return { total: rows.length, created, updated, failed: errors.length, errors: errors.slice(0, 50) };
  });
  app.get('/api/uploads', async () => all(db, 'SELECT id,at,dataset,filename,by_user,rows_total,rows_ok,rows_failed FROM uploads ORDER BY id DESC LIMIT 10'));
}
