import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import { Plus, Trash2, KeyRound, PanelRightOpen, Sparkles } from 'lucide-react';
import { Card, CardHeader, CardBody, Badge, StatCard } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input, Select, Textarea } from '../components/ui/Input';
import { DataTable } from '../components/ui/DataTable';
import { Modal, ConfirmDialog, Drawer } from '../components/ui/Modal';
import { ManagerPinModal } from '../components/ui/ManagerPinModal';
import { pushToast } from '../store/uiSlice';
import { formatINR } from '../lib/format';

const SAMPLE_DESIGN_ROWS = [
  { id: '1', sku: 'KRT-MAR-XL', name: 'Handloom Cotton Kurta (XL / Maroon)', gst: '5%', stock: 24, price: 899 },
  { id: '2', sku: 'EAR-BT-PRO', name: 'TWS Bluetooth Earbuds (Black)', gst: '18%', stock: 4, price: 1499 },
  { id: '3', sku: 'RICE-BSM-5K', name: 'Premium Basmati Rice (5 kg Pack)', gst: '5%', stock: 0, price: 540 },
];

export function DesignSystemPage() {
  const dispatch = useDispatch();
  const [tableMode, setTableMode] = useState('populated');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);

  const filteredRows =
    tableMode === 'empty'
      ? []
      : SAMPLE_DESIGN_ROWS.filter(
          (r) => r.name.toLowerCase().includes(search.toLowerCase()) || r.sku.toLowerCase().includes(search.toLowerCase())
        );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#14181F]">Bazaar Ledger — UI Design System</h1>
          <p className="mt-1 text-sm text-[#525866]">
            Reusable tokens, accessible inputs, tabular data grids, dialogs, drawers, and Counter state components.
          </p>
        </div>
        <Button
          variant="secondary"
          leftIcon={Sparkles}
          onClick={() =>
            dispatch(pushToast({ type: 'success', title: 'Design Token Verified', message: 'Toast notifications render cleanly above mobile bars.' }))
          }
        >
          Test Toast Notification
        </Button>
      </div>

      {renderDesignSystemSections({
        tableMode, setTableMode, search, setSearch, filteredRows,
        modalOpen, setModalOpen, confirmOpen, setConfirmOpen, drawerOpen, setDrawerOpen, pinOpen, setPinOpen, dispatch,
      })}
    </div>
  );
}

function renderDesignSystemSections({
  tableMode, setTableMode, search, setSearch, filteredRows,
  modalOpen, setModalOpen, confirmOpen, setConfirmOpen, drawerOpen, setDrawerOpen, pinOpen, setPinOpen, dispatch,
}) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Today's Gross Sales" value="₹48,250.00" deltaPercent={14.2} subtext="38 GST bills" />
        <StatCard label="Historical Net Profit" value="₹11,420.00" deltaPercent={8.5} accent="blue" subtext="Net of expenses" />
        <StatCard label="Low-Stock Variants" value="6 SKUs" accent="amber" subtext="Below reorder level" />
        <StatCard label="Customer Khata Due" value="₹9,800.00" accent="crimson" subtext="4 pending accounts" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Buttons & Semantic Badges" subtitle="44px+ touch height, disabled loading lock, clear hierarchy" />
          <CardBody className="space-y-4">
            <div className="flex flex-wrap gap-2.5">
              <Button leftIcon={Plus}>Primary Action</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="danger" leftIcon={Trash2} onClick={() => setConfirmOpen(true)}>Destructive</Button>
              <Button loading>Saving...</Button>
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <Badge variant="success">Paid / In Stock</Badge>
              <Badge variant="warning">Partial / Low Stock</Badge>
              <Badge variant="danger">Out of Stock / Below Cost</Badge>
              <Badge variant="info">IGST 18%</Badge>
              <Badge variant="brand">Code 128</Badge>
              <Badge variant="neutral">Archived</Badge>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Form Controls & Interactive Overlays" subtitle="Accessible labels, validation alerts, modals & drawers" />
          <CardBody className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input id="ds-sku" label="Variant SKU" placeholder="e.g., KURTA-MAR-XL" required hint="Uppercase unique code" />
              <Select
                id="ds-gst"
                label="GST Slab"
                options={[
                  { value: '5', label: 'GST 5% (Apparel)' },
                  { value: '12', label: 'GST 12%' },
                  { value: '18', label: 'GST 18%' },
                ]}
              />
            </div>
            <Input id="ds-err" label="Selling Price (Validation Example)" defaultValue="-50" error="Selling price must be zero or greater" />
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" variant="outline" onClick={() => setModalOpen(true)}>Open Modal</Button>
              <Button size="sm" variant="outline" leftIcon={PanelRightOpen} onClick={() => setDrawerOpen(true)}>Open Drawer</Button>
              <Button size="sm" variant="secondary" leftIcon={KeyRound} onClick={() => setPinOpen(true)}>Test Manager PIN</Button>
            </div>
          </CardBody>
        </Card>
      </div>

      {renderDesignTableAndModals({
        tableMode, setTableMode, search, setSearch, filteredRows,
        modalOpen, setModalOpen, confirmOpen, setConfirmOpen, drawerOpen, setDrawerOpen, pinOpen, setPinOpen, dispatch,
      })}
    </>
  );
}


function renderDesignTableAndModals({
  tableMode, setTableMode, search, setSearch, filteredRows,
  modalOpen, setModalOpen, confirmOpen, setConfirmOpen, drawerOpen, setDrawerOpen, pinOpen, setPinOpen, dispatch,
}) {
  return (
    <>
      <Card>
        <CardHeader
          title="Data Grid States (Populated, Skeleton, Empty & Error)"
          subtitle="Tabular currency numerals and responsive horizontal scroll"
          action={
            <div className="flex flex-wrap gap-1.5">
              {['populated', 'loading', 'empty', 'error'].map((m) => (
                <Button key={m} size="sm" variant={tableMode === m ? 'primary' : 'outline'} onClick={() => setTableMode(m)}>
                  {m.charAt(0).toUpperCase() + m.slice(1)}
                </Button>
              ))}
            </div>
          }
        />
        <CardBody>
          <DataTable
            columns={[
              { key: 'sku', header: 'SKU', numeric: true },
              { key: 'name', header: 'Product / Variant' },
              { key: 'gst', header: 'GST', align: 'right', numeric: true },
              {
                key: 'stock',
                header: 'Stock',
                align: 'right',
                numeric: true,
                render: (r) => (
                  <Badge variant={r.stock > 5 ? 'success' : r.stock > 0 ? 'warning' : 'danger'}>{r.stock} pcs</Badge>
                ),
              },
              { key: 'price', header: 'Selling Price', align: 'right', numeric: true, render: (r) => formatINR(r.price) },
            ]}
            rows={filteredRows}
            loading={tableMode === 'loading'}
            error={tableMode === 'error' ? 'Sample network timeout demonstrating non-destructive error state.' : ''}
            onRetry={() => setTableMode('populated')}
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Filter sample SKU or name..."
            emptyActionLabel="Reset View"
            onEmptyAction={() => {
              setSearch('');
              setTableMode('populated');
            }}
          />
        </CardBody>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Standard Dialog Example"
        description="Supports Escape key, backdrop close, and action footer."
        footer={<Button onClick={() => setModalOpen(false)}>Done</Button>}
      >
        <Textarea id="ds-note" label="Invoice Footer Note" defaultValue="Goods once sold can be exchanged within 7 days with tag intact." />
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          dispatch(pushToast({ type: 'info', title: 'Confirmed', message: 'Destructive action dialog verified.' }));
        }}
        title="Archive Product Variant?"
        description="Historical invoices will remain intact, and this variant will stop appearing in new POS searches."
        confirmLabel="Archive Variant"
      />

      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Variant Stock Drawer" subtitle="Slide-over inspection panel">
        <p className="text-sm text-[#525866]">
          Drawers keep counter operators in context on both desktop monitors and mobile screens without losing scroll position.
        </p>
      </Drawer>

      <ManagerPinModal
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        onApproved={(res) =>
          dispatch(pushToast({ type: 'success', title: 'Manager PIN Verified', message: `Approved by ${res.approvedBy.full_name}` }))
        }
      />
    </>
  );
}

