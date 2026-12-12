import { describe, it, expect, beforeEach } from 'vitest';
import ExcelJS from 'exceljs';
import { loadApp } from './helpers/loadApp.js';
import { seedBase } from './helpers/fixtures.js';
import { mockSb } from './helpers/mockSb.js';

// X1–X6: exportar movimientos a Excel, editarlo y volver a subirlo. Los xlsx se escriben y se leen con
// ExcelJS de verdad (la misma versión que la app carga del CDN).

function cargar() {
  const win = loadApp();
  seedBase(win);
  win.ExcelJS = ExcelJS;
  win.STATE.movimientos = [
    { id: 'm1', fecha: '2026-11-03', centroId: 'c-ef', categoriaId: 'cat-super', subcategoriaId: 'sub-verd', proveedor: 'Verdulería Pepe', detalle: '', ingreso: 0, egreso: 1500, tarjeta: false, tarjetaMarca: '', cuotas: '' },
    { id: 'm2', fecha: '2026-11-02', centroId: 'c-ea', categoriaId: 'cat-super', subcategoriaId: '', proveedor: 'Kiosco', detalle: 'golosinas', ingreso: 0, egreso: 800, tarjeta: false, tarjetaMarca: '', cuotas: '' },
    { id: 'm3', fecha: '2026-11-01', centroId: 'c-ea', categoriaId: 'cat-suel', subcategoriaId: '', proveedor: 'Empresa SA', detalle: '', ingreso: 500000, egreso: 0, tarjeta: false, tarjetaMarca: '', cuotas: '' },
    { id: 'm4', fecha: '2026-10-30', centroId: 'c-ef', categoriaId: 'cat-super', subcategoriaId: 'sub-carn', proveedor: 'Carnicería', detalle: '', ingreso: 0, egreso: 9000, tarjeta: true, tarjetaMarca: 'Visa', cuotas: '1/3' },
  ];
  return win;
}

// Exporta lo que hay, deja que `editar` cambie la hoja Movimientos (columnas por nombre) y devuelve las
// hojas tal como las lee la app al subir el archivo.
async function exportarEditarYLeer(win, editar) {
  const wbApp = win.armarExcelMovimientos(win.movimientosFiltrados(win.STATE.filtros), win.STATE.filtros);
  const buffer = await wbApp.xlsx.writeBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const hoja = wb.getWorksheet('Movimientos');
  const columna = {};
  hoja.getRow(1).eachCell((celda, n) => { columna[celda.value] = n; });
  const filaDe = id => { let r = null; hoja.eachRow((row, n) => { if (row.getCell(columna['ID (no tocar)']).value === id) r = n; }); return hoja.getRow(r); };
  if (editar) editar({ hoja, columna, filaDe });
  const editado = await wb.xlsx.writeBuffer();
  return win.leerHojasXlsx(editado);
}

describe('Exportar a Excel: ID, desplegables y movimientos exportados', () => {
  it('agrega la columna ID, las listas (hoja oculta) con validación, y la hoja muy oculta de IDs', async () => {
    const win = cargar();
    const wbApp = win.armarExcelMovimientos(win.movimientosFiltrados(win.STATE.filtros), win.STATE.filtros);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await wbApp.xlsx.writeBuffer());
    const hoja = wb.getWorksheet('Movimientos');
    expect(hoja.getRow(1).values.slice(1)).toContain('ID (no tocar)');
    expect(hoja.getCell('B2').dataValidation).toMatchObject({ type: 'list', formulae: ['Listas!$A$1:$A$2'], errorStyle: 'stop' });
    expect(hoja.getCell('C2').dataValidation).toMatchObject({ type: 'list', formulae: ['Listas!$B$1:$B$3'], errorStyle: 'warning' });
    expect(hoja.getCell('D50').dataValidation).toMatchObject({ formulae: ['Listas!$C$1:$C$2'], errorStyle: 'warning' });
    expect(hoja.getCell('I2').dataValidation).toMatchObject({ formulae: ['Listas!$D$1:$D$2'] });
    const listas = wb.getWorksheet('Listas');
    expect(listas.state).toBe('hidden');
    expect(listas.getColumn(2).values.slice(1)).toEqual(['Sueldo', 'Supermercado', 'Transferencia entre centros']);
    const ids = wb.getWorksheet('IDs exportados');
    expect(ids.state).toBe('veryHidden');
    expect(ids.getColumn(1).values.slice(1)).toEqual(['m1', 'm2', 'm3', 'm4']);
  });
});

describe('Subir Excel editado: análisis', () => {
  let win;
  beforeEach(() => { win = cargar(); });

  it('sin cambios, no hay nada para aplicar', async () => {
    const res = win.analizarExcelMovimientos(await exportarEditarYLeer(win));
    expect(res.errores).toEqual([]);
    expect(res.sinCambios).toBe(4);
    expect([res.cambios.length, res.nuevos.length, res.borrados.length]).toEqual([0, 0, 0]);
  });

  it('detecta cambios campo por campo, filas nuevas, borradas y lo que hay que crear', async () => {
    const hojas = await exportarEditarYLeer(win, ({ hoja, columna, filaDe }) => {
      const m2 = filaDe('m2');
      m2.getCell(columna['Categoría']).value = 'Mascotas';
      m2.getCell(columna['Subcategoría']).value = 'Veterinaria';
      m2.getCell(columna['Egreso']).value = 950;
      const m1 = filaDe('m1');
      m1.getCell(columna['Categoría']).value = 'supermercado';   // mayúsculas: no es un cambio
      m1.getCell(columna['Subcategoría']).value = 'Carniceria';
      m1.getCell(columna['Contraparte']).value = 'Verdulería Pepe ';  // espacio de más: tampoco
      hoja.spliceRows(filaDe('m3').number, 1);
      hoja.addRow(['05/11/2026', 'EF · Efectivo Franco', 'Supermercado', 'Almacén', 'Chino', '', null, 2300, 'No', '', '', '']);
    });
    const res = win.analizarExcelMovimientos(hojas);
    expect(res.errores).toEqual([]);
    expect(res.cambios.map(c => [c.movId, c.campos])).toEqual([
      ['m1', ['subcategoria']],
      ['m2', ['categoria', 'subcategoria', 'egreso']],
    ]);
    expect(res.nuevos.map(n => [n.mov.fecha, n.mov.centroId, n.mov.categoriaId, n.mov.subcategoriaNombre, n.mov.proveedor, n.mov.egreso]))
      .toEqual([['2026-11-05', 'c-ef', 'cat-super', 'Almacén', 'Chino', 2300]]);
    expect(res.borrados.map(b => b.movId)).toEqual(['m3']);
    expect(res.sinCambios).toBe(1);
    expect(res.crear).toEqual({
      categorias: ['Mascotas'],
      subcategorias: [{ categoria: 'Mascotas', nombre: 'Veterinaria', existeEn: '' }, { categoria: 'Supermercado', nombre: 'Almacén', existeEn: '' }],
    });
  });

  it('un movimiento sin categoría ni centro se exporta vacío y no cuenta como cambio (tampoco el "—" de exports viejos)', async () => {
    win.STATE.movimientos.push({ id: 'm5', fecha: '2026-10-29', centroId: '', categoriaId: '', subcategoriaId: '', proveedor: 'Sin categorizar', detalle: '', ingreso: 0, egreso: 100, tarjeta: false, tarjetaMarca: '', cuotas: '' });
    let exportado;
    const hojas = await exportarEditarYLeer(win, ({ columna, filaDe }) => {
      const fila = filaDe('m5');
      exportado = [fila.getCell(columna['Centro de Costo']).value, fila.getCell(columna['Categoría']).value];
      fila.getCell(columna['Centro de Costo']).value = '—';
      fila.getCell(columna['Categoría']).value = '—';
    });
    expect(exportado.map(v => v || '')).toEqual(['', '']);
    const res = win.analizarExcelMovimientos(hojas);
    expect(res.errores).toEqual([]);
    expect(res.cambios).toEqual([]);
    expect(res.crear.categorias).toEqual([]);
    expect(res.sinCambios).toBe(5);
  });

  it('marca las filas con errores y no las aplica', async () => {
    const hojas = await exportarEditarYLeer(win, ({ hoja, columna, filaDe }) => {
      filaDe('m1').getCell(columna['Fecha']).value = '31/02/2026';
      filaDe('m2').getCell(columna['Centro de Costo']).value = 'Banco Inventado';
      filaDe('m3').getCell(columna['Egreso']).value = 10;
      filaDe('m4').getCell(columna['Tarjeta']).value = 'Quizás';
      hoja.addRow(['01/11/2026', 'EF · Efectivo Franco', 'Supermercado', '', 'X', '', null, 5, 'No', '', '', 'id-de-otra-familia']);
      hoja.addRow(['01/11/2026', 'EF · Efectivo Franco', '', '', '', '', null, null, 'No', '', '', '']);
    });
    const res = win.analizarExcelMovimientos(hojas);
    expect(res.errores.map(e => e.texto)).toEqual([
      'La fecha "31/02/2026" no es válida (usá dd/mm/aaaa).',
      'El centro de costo "Banco Inventado" no existe (los centros se crean en ABM).',
      'Tiene ingreso y egreso a la vez: dejá uno solo.',
      'En Tarjeta va "Sí" o "No".',
      'El ID no corresponde a ningún movimiento en pesos de la familia (¿se cambió o es de otro archivo?).',
      'Falta la categoría. Falta la contraparte. Falta el monto (ingreso o egreso).',
    ]);
    expect(res.cambios).toEqual([]);
    expect(res.borrados).toEqual([]);  // las filas con error siguen en el archivo: no se borran
  });

  it('una subcategoría de otra categoría se crea en la elegida, avisando dónde existe', async () => {
    const hojas = await exportarEditarYLeer(win, ({ columna, filaDe }) => {
      filaDe('m3').getCell(columna['Subcategoría']).value = 'Verduleria';
    });
    const res = win.analizarExcelMovimientos(hojas);
    expect(res.crear.subcategorias).toEqual([{ categoria: 'Sueldo', nombre: 'Verduleria', existeEn: 'Supermercado' }]);
  });

  it('sin columna ID avisa que hay que exportarlo de nuevo; sin la hoja de IDs no borra nada', async () => {
    expect(win.analizarExcelMovimientos([{ nombre: 'Hoja1', filas: [['Fecha', 'Contraparte'], ['01/11/2026', 'x']] }]).error)
      .toContain('no tiene la columna ID');
    const hojas = (await exportarEditarYLeer(win, ({ hoja, filaDe }) => hoja.spliceRows(filaDe('m3').number, 1)))
      .filter(h => h.nombre !== 'IDs exportados');
    const res = win.analizarExcelMovimientos(hojas);
    expect(res.sinIdsExportados).toBe(true);
    expect(res.borrados).toEqual([]);
  });
});

describe('Subir Excel editado: vista previa y aplicar', () => {
  let win, sb;
  beforeEach(async () => {
    win = cargar();
    sb = mockSb();
    win.sb = sb.client;
    win.STATE.activeTab = 'movimientos';
    const hojas = await exportarEditarYLeer(win, ({ hoja, columna, filaDe }) => {
      filaDe('m2').getCell(columna['Categoría']).value = 'Mascotas';
      filaDe('m1').getCell(columna['Detalle']).value = 'feria';
      hoja.spliceRows(filaDe('m3').number, 1);
      hoja.addRow(['05/11/2026', 'EF', 'Supermercado', 'Almacén', 'Chino', '', null, 2300, 'No', '', '', '']);
    });
    win.leerHojasXlsx = () => Promise.resolve(hojas);
    await win.cargarExcelEditado({ name: 'movimientos.xlsx', arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) });
  });

  it('muestra cambios, nuevos, borrados y lo que se va a crear', () => {
    const texto = win.document.getElementById('excel-editado').textContent;
    expect(texto).toContain('2 movimiento(s) con cambios · 1 nuevo(s) · 1 a borrar · 1 sin cambios');
    expect(texto).toContain('Categoría: Supermercado → Mascotas');
    expect(texto).toContain('categoría Mascotas');
    expect(texto).toContain('subcategoría Supermercado › Almacén');
    expect(texto).toContain('Empresa SA');
  });

  it('aplica solo lo tildado: crea categorías, actualiza, inserta y borra', async () => {
    const tilde = win.document.querySelector('[data-excel-key="b' + 'm3"]');
    tilde.checked = false;
    tilde.dispatchEvent(new win.Event('change', { bubbles: true }));
    await win.handleAction('excel-editado-aplicar');
    const ops = sb.calls.map(c => c.op + ':' + c.table);
    expect(ops).toEqual(['insert:categorias', 'insert:subcategorias', 'upsert:movimientos', 'insert:movimientos']);
    const mascotas = sb.calls[0].rows[0];
    expect(mascotas).toMatchObject({ nombre: 'Mascotas' });
    expect(sb.calls[2].rows.map(r => [r.id, r.categoria_id, r.detalle])).toEqual([['m1', 'cat-super', 'feria'], ['m2', mascotas.id, 'golosinas']]);
    expect(sb.calls[3].rows[0]).toMatchObject({ fecha: '2026-11-05', centro_id: 'c-ef', proveedor: 'Chino', egreso: 2300, subcategoria_id: sb.calls[1].rows[0].id });
    expect(win.STATE.movimientos.map(m => m.id)).toContain('m3');
    expect(win.STATE.movimientos.find(m => m.id === 'm2').categoriaId).toBe(mascotas.id);
    expect(win.STATE.excelEditado).toBe(null);
    expect(win.document.getElementById('app').textContent).toContain('Excel aplicado: 2 movimiento(s) editado(s), 1 nuevo(s) y 0 borrado(s); se crearon 1 categoría(s) y 1 subcategoría(s).');
  });

  it('borra los que se sacaron del Excel', async () => {
    await win.handleAction('excel-editado-aplicar');
    expect(sb.calls.filter(c => c.op === 'delete').map(c => c.val)).toEqual(['m3']);
    expect(win.STATE.movimientos.map(m => m.id)).not.toContain('m3');
  });

  it('el superadmin (solo lectura) no ve el botón de subir', () => {
    win.STATE.soloLectura = true;
    win.STATE.excelEditado = null;
    win.render();
    expect(win.document.querySelector('[data-action="subir-excel-editado"]')).toBe(null);
  });
});
