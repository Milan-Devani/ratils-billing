'use strict';

const DEFAULT_UNITS = [
  { code: 'pcs', name: 'Pieces', allow_decimal: false },
  { code: 'pair', name: 'Pairs', allow_decimal: false },
  { code: 'set', name: 'Sets', allow_decimal: false },
  { code: 'box', name: 'Boxes', allow_decimal: false },
  { code: 'pack', name: 'Packs', allow_decimal: false },
  { code: 'kg', name: 'Kilograms', allow_decimal: true },
  { code: 'g', name: 'Grams', allow_decimal: true },
  { code: 'ltr', name: 'Litres', allow_decimal: true },
  { code: 'ml', name: 'Millilitres', allow_decimal: true },
  { code: 'mtr', name: 'Metres', allow_decimal: true },
];

const DEFAULT_TAX_SLABS = [
  { name: 'GST 0% (Exempt / Nil)', rate: 0, cgst: 0, sgst: 0, igst: 0, is_default: false },
  { name: 'GST 3% (Jewellery / Bullion)', rate: 3, cgst: 1.5, sgst: 1.5, igst: 3, is_default: false },
  { name: 'GST 5% (Essentials / Apparel <=1000)', rate: 5, cgst: 2.5, sgst: 2.5, igst: 5, is_default: true },
  { name: 'GST 12% (Standard I / Apparel >1000)', rate: 12, cgst: 6, sgst: 6, igst: 12, is_default: false },
  { name: 'GST 18% (Electronics / Cosmetics / Standard II)', rate: 18, cgst: 9, sgst: 9, igst: 18, is_default: false },
  { name: 'GST 28% (Luxury)', rate: 28, cgst: 14, sgst: 14, igst: 28, is_default: false },
];

const DEFAULT_PAYMENT_METHODS = [
  { code: 'cash', name: 'Cash', method_type: 'cash', is_system: true, sort_order: 1 },
  { code: 'upi', name: 'UPI (GPay / PhonePe / Paytm)', method_type: 'upi', is_system: true, sort_order: 2 },
  { code: 'card', name: 'Debit / Credit Card', method_type: 'card', is_system: true, sort_order: 3 },
  { code: 'bank_transfer', name: 'NEFT / IMPS / Bank Transfer', method_type: 'bank_transfer', is_system: true, sort_order: 4 },
  { code: 'credit', name: 'Customer Credit (Khata)', method_type: 'credit', is_system: true, sort_order: 5 },
];

const DEFAULT_EXPENSE_CATEGORIES = [
  'Shop Rent',
  'Electricity & Utilities',
  'Staff Salaries & Tea',
  'Transport & Hamali',
  'Packaging & Carry Bags',
  'Shop Maintenance',
  'Marketing & Printing',
  'Miscellaneous',
];

const DEFAULT_ATTRIBUTES = [
  { name: 'Size', code: 'clothing_size', vertical: 'clothing', input_type: 'select', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', 'Free Size'], sort_order: 1 },
  { name: 'Color', code: 'color', vertical: 'clothing', input_type: 'select', options: ['Black', 'White', 'Navy', 'Maroon', 'Olive', 'Mustard', 'Sky Blue', 'Beige', 'Pink', 'Red'], sort_order: 2 },
  { name: 'Fabric', code: 'fabric', vertical: 'clothing', input_type: 'select', options: ['Cotton', 'Linen', 'Silk', 'Rayon', 'Denim', 'Polyester', 'Blend'], is_variant_axis: false, sort_order: 3 },
  { name: 'Footwear Size (UK/India)', code: 'footwear_size', vertical: 'footwear', input_type: 'select', options: ['4', '5', '6', '7', '8', '9', '10', '11', '12'], sort_order: 4 },
  { name: 'Material', code: 'footwear_material', vertical: 'footwear', input_type: 'select', options: ['Leather', 'Synthetic', 'Canvas', 'Mesh', 'EVA / Rubber'], sort_order: 5 },
  { name: 'Storage / RAM', code: 'storage_ram', vertical: 'electronics', input_type: 'select', options: ['4GB/64GB', '6GB/128GB', '8GB/128GB', '8GB/256GB', '12GB/256GB', '64GB', '128GB', '256GB'], sort_order: 6 },
  { name: 'Compatible Model', code: 'device_model', vertical: 'electronics', input_type: 'text', options: [], sort_order: 7 },
  { name: 'Net Weight / Pack', code: 'net_weight', vertical: 'grocery', input_type: 'select', options: ['100g', '200g', '250g', '500g', '1kg', '2kg', '5kg', '10kg', '500ml', '1L'], sort_order: 8 },
  { name: 'Shade / Tone', code: 'cosmetic_shade', vertical: 'cosmetics', input_type: 'select', options: ['01 Ivory', '02 Natural Beige', '03 Warm Sand', '04 Honey', 'Ruby Red', 'Rose Nude', 'Coral'], sort_order: 9 },
  { name: 'Volume / Weight', code: 'cosmetic_volume', vertical: 'cosmetics', input_type: 'select', options: ['15ml', '30ml', '50ml', '100ml', '200ml', '10g', '50g'], sort_order: 10 },
  { name: 'Purity / Finish', code: 'jewellery_purity', vertical: 'jewellery', input_type: 'select', options: ['22K Gold', '18K Gold', '925 Sterling Silver', 'Rose Gold Plated', 'Oxidised'], sort_order: 11 },
];

const DEFAULT_WHATSAPP_TEMPLATES = [
  {
    purpose: 'invoice_pdf',
    name: 'Invoice Receipt with PDF',
    meta_template_name: 'retail_invoice_receipt',
    language_code: 'en',
    has_document_header: true,
    body_preview: 'Namaste {{1}}, thank you for shopping at {{2}}. Your bill {{3}} for Rs. {{4}} is attached.',
    variable_mapping: ['customer_name', 'shop_name', 'invoice_number', 'grand_total'],
    is_default: true,
  },
  {
    purpose: 'birthday_greeting',
    name: 'Customer Birthday Greeting',
    meta_template_name: 'customer_birthday_wish',
    language_code: 'en',
    has_document_header: false,
    body_preview: 'Wishing you a very Happy Birthday, {{1}}! Warm wishes from {{2}}. {{3}}',
    variable_mapping: ['customer_name', 'shop_name', 'birthday_discount_note'],
    is_default: true,
  },
];

module.exports = {
  DEFAULT_UNITS,
  DEFAULT_TAX_SLABS,
  DEFAULT_PAYMENT_METHODS,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_ATTRIBUTES,
  DEFAULT_WHATSAPP_TEMPLATES,
};
