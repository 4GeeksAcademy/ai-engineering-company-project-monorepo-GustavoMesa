import type { FormEventHandler } from "react";

type ProductOption = {
  id: string;
  name: string;
  sku: string;
};

type LocationOption = {
  id: string;
  name: string;
};

type MovementType = "ENTRADA" | "SALIDA" | "MERMA";

type MovementFormProps = {
  products: ProductOption[];
  locations: LocationOption[];
  selectedProduct: string;
  selectedLocation: string;
  productUnit: string;
  movementType: MovementType;
  quantity: string;
  reference: string;
  notes: string;
  submitting: boolean;
  onClose: () => void;
  onProductChange: (value: string) => void;
  onLocationChange: (value: string) => void;
  onMovementTypeChange: (value: MovementType) => void;
  onQuantityChange: (value: string) => void;
  onReferenceChange: (value: string) => void;
  onNotesChange: (value: string) => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
};

export default function MovementForm({
  products,
  locations,
  selectedProduct,
  selectedLocation,
  productUnit,
  movementType,
  quantity,
  reference,
  notes,
  submitting,
  onClose,
  onProductChange,
  onLocationChange,
  onMovementTypeChange,
  onQuantityChange,
  onReferenceChange,
  onNotesChange,
  onSubmit,
}: MovementFormProps) {
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="movement-modal" role="dialog" aria-modal="true" aria-labelledby="movement-title">
        <div className="modal-heading">
          <div>
            <p className="eyebrow">INVENTARIO · NUEVO REGISTRO</p>
            <h2 id="movement-title">Registrar movimiento</h2>
          </div>
          <button className="close-button" onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>
        <p className="modal-intro">Registra una entrada, salida o merma. La existencia se recalculará desde el historial.</p>
        <form onSubmit={onSubmit}>
          <label>Producto<select required value={selectedProduct} onChange={(event) => onProductChange(event.target.value)}>{products.map((product) => <option value={product.id} key={product.id}>{product.name} · {product.sku}</option>)}</select></label>
          <label>Local<select required value={selectedLocation} onChange={(event) => onLocationChange(event.target.value)}>{locations.map((location) => <option value={location.id} key={location.id}>{location.name}</option>)}</select></label>
          <div className="form-row">
            <label>Tipo de movimiento<select value={movementType} onChange={(event) => onMovementTypeChange(event.target.value as MovementType)}><option value="ENTRADA">Entrada</option><option value="SALIDA">Salida</option><option value="MERMA">Merma</option></select></label>
            <label>Cantidad ({productUnit})<input required type="number" min="0.01" step="any" value={quantity} onChange={(event) => onQuantityChange(event.target.value)} placeholder="0" /></label>
          </div>
          <label>Referencia <span className="optional">(opcional)</span><input value={reference} onChange={(event) => onReferenceChange(event.target.value)} placeholder="Factura, venta u orden" /></label>
          <label>Notas <span className="optional">(opcional)</span><textarea value={notes} onChange={(event) => onNotesChange(event.target.value)} rows={3} placeholder="Añade un detalle para trazabilidad" /></label>
          <div className="modal-note"><span>i</span> Fecha y hora se asignan automáticamente al registrar.</div>
          <div className="modal-actions">
            <button type="button" className="secondary-button" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="primary-button" disabled={submitting || !products.length || !locations.length}>
              {submitting ? "Registrando…" : "Confirmar movimiento"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}