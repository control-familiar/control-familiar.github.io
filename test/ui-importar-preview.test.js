import { describe, it, expect, beforeEach } from 'vitest';
import { loadApp } from './helpers/loadApp.js';
import { seedBase } from './helpers/fixtures.js';

// Regresión: al sacar el centro por defecto (R4, fase 6) quedó una referencia a una variable borrada y
// "Previsualizar" cortaba con un error apenas el parser encontraba movimientos.
describe('Importar: previsualizar', () => {
  it('arma la vista previa con el Centro de Costo vacío, sin errores', async () => {
    const win = loadApp();
    seedBase(win);
    win.STATE.activeTab = 'importar';
    win.STATE.importEntidad = 'santander';
    win.STATE.importRaw = 'texto del resumen';
    win.runParser = () => ({ rows: [{ fecha: '01/10/26', proveedor: 'Kiosco', tipo: 'Compra', monto: '-100' }], error: null });
    await win.handleAction('preview-import');
    expect(win.STATE.importPreview).toHaveLength(1);
    expect(win.STATE.importPreview[0].centroId).toBe('');
    expect(win.STATE.importMsg).toBe(null);
    const proveedor = win.document.querySelector('[data-rowid="' + win.STATE.importPreview[0].id + '"][data-field="proveedor"]');
    expect(proveedor.value).toBe('Kiosco');
  });

  it('si hubo filas omitidas, lo avisa', async () => {
    const win = loadApp();
    seedBase(win);
    win.STATE.activeTab = 'importar';
    win.STATE.importEntidad = 'santander';
    win.STATE.importRaw = 'texto del resumen';
    win.runParser = () => ({ rows: [{ fecha: '01/10/26', proveedor: 'Kiosco', tipo: '', monto: '-100' }], error: null, omitidas: 2 });
    await win.handleAction('preview-import');
    expect(win.STATE.importMsg.text).toContain('2 fila(s) en dólares no se importaron');
  });
});

describe('Importar: Galicia (Excel)', () => {
  const filas = [
    ['Fecha', 'Movimiento', 'Débito', 'Crédito', 'Saldo Parcial', 'Comentarios'],
    ['09/12/2026', 'TRANSFERENCIA A TERCEROS\n Juana Pérez\n 27111111118\n VARIOS', '-1.000,00', '0,00', '5', ''],
  ];
  let win;
  beforeEach(() => {
    win = loadApp();
    seedBase(win);
    win.STATE.activeTab = 'importar';
    win.STATE.importEntidad = 'galicia_excel';
    win.render();
  });

  it('pide el archivo en vez del texto, y avisa si se previsualiza sin elegirlo', async () => {
    expect(win.document.getElementById('imp-archivo')).not.toBe(null);
    expect(win.document.getElementById('imp-raw')).toBe(null);
    await win.handleAction('preview-import');
    expect(win.STATE.importMsg.text).toBe('Elegí el archivo del extracto primero.');
  });

  it('al elegir el archivo lo lee, muestra su nombre y Previsualizar arma la vista previa', async () => {
    win.leerFilasXlsx = () => Promise.resolve(filas);
    await win.cargarArchivoImportacion({ name: 'Extracto_123.xlsx', arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) });
    expect(win.document.getElementById('app').textContent).toContain('Elegido: Extracto_123.xlsx');
    await win.handleAction('preview-import');
    expect(win.STATE.importPreview.map(r => [r.proveedor, r.detalle, r.monto])).toEqual([
      ['Juana Pérez', 'TRANSFERENCIA A TERCEROS · 27111111118 · VARIOS', -1000],
    ]);
  });

  it('si el archivo no se puede leer, lo avisa', async () => {
    win.leerFilasXlsx = () => Promise.reject(new Error('zip roto'));
    await win.cargarArchivoImportacion({ name: 'otro.pdf', arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) });
    expect(win.STATE.importArchivoFilas).toBe(null);
    expect(win.STATE.importMsg.text).toContain('No se pudo leer el archivo (zip roto)');
  });
});

describe('Importar: columnas de la previsualización', () => {
  const encabezados = win => [...win.document.querySelectorAll('#import-preview-table thead th')].map(th => th.textContent);
  async function previsualizar(entidad) {
    const win = loadApp();
    seedBase(win);
    win.STATE.activeTab = 'importar';
    win.STATE.importEntidad = entidad;
    win.STATE.importVencimiento = '2026-11-10';
    win.STATE.importRaw = 'texto';
    win.runParser = () => ({ rows: [{ fecha: '01/10/26', proveedor: 'Kiosco', tipo: '', monto: -100 }, { fecha: '02/10/26', proveedor: 'Sueldo', tipo: '', monto: 500 }], error: null });
    await win.handleAction('preview-import');
    return win;
  }

  it('en una cuenta no muestra Fecha de consumo ni Cuotas, y el monto va en una sola columna con signo', async () => {
    const win = await previsualizar('galicia_excel');
    expect(encabezados(win)).toEqual(['', 'Fecha', 'Centro', 'Categoría', 'Subcategoría', 'Contraparte', 'Detalle', 'Monto', 'Regla']);
    const montos = [...win.document.querySelectorAll('#import-preview-table tbody td.num')];
    expect(montos.map(td => [td.textContent, td.classList.contains('egreso')])).toEqual([['-100,00', true], ['500,00', false]]);
  });

  it('en tarjeta sí muestra Fecha de consumo y Cuotas', async () => {
    const win = await previsualizar('tarjeta');
    expect(encabezados(win)).toEqual(['', 'Fecha', 'Fecha de consumo', 'Centro', 'Categoría', 'Subcategoría', 'Contraparte', 'Detalle', 'Cuotas', 'Monto', 'Regla']);
  });
});

describe('Importar: desmarcar los posibles duplicados', () => {
  it('un botón destilda de una vez las filas marcadas como posible duplicado', async () => {
    const win = loadApp();
    seedBase(win);
    win.STATE.movimientos = [{ id: 'ya', fecha: '2026-10-01', centroId: 'c-ef', categoriaId: '', subcategoriaId: '', proveedor: 'Kiosco', detalle: '', ingreso: 0, egreso: 100 }];
    win.STATE.activeTab = 'importar';
    win.STATE.importEntidad = 'santander';
    win.STATE.importRaw = 'texto';
    win.runParser = () => ({ rows: [
      { fecha: '01-10-26', proveedor: 'Kiosco', tipo: '', monto: -100 },
      { fecha: '02-10-26', proveedor: 'Panadería', tipo: '', monto: -50 },
    ], error: null });
    await win.handleAction('preview-import');
    win.STATE.importPreview.forEach(r => { r.centroId = 'c-ef'; });  // el duplicado se detecta con el centro elegido
    win.render();
    const boton = () => win.document.querySelector('[data-action="import-desmarcar-duplicados"]');
    expect(boton().textContent).toBe('Desmarcar el duplicado');
    boton().click();
    expect(win.STATE.importPreview.map(r => [r.proveedor, r.incluir])).toEqual([['Kiosco', false], ['Panadería', true]]);
    expect(boton()).toBe(null);
    expect(win.document.getElementById('app').textContent).toContain('Todos desmarcados.');
    expect(win.document.getElementById('app').textContent).toContain('Importar 1 movimiento(s)');
  });
});
