/**
 * GET /inventory/sellable - the billing screen's product picker.
 *
 * Open to anyone who can bill, including receptionists. Deliberately carries
 * no cost price: selling a product does not require knowing the margin on it.
 */
export type SellableProduct = {
  id: string;
  name: string;
  brand: string | null;
  sellingPrice: string;
  currentStock: number;
};

/**
 * GET /inventory/products - the management view, Owner+ only.
 * Everything the stock room needs, including what it cost.
 */
export type Product = {
  id: string;
  name: string;
  brand: string | null;
  category: string | null;
  sku: string | null;
  costPrice: string;
  sellingPrice: string;
  mrp: string | null;
  isActive: boolean;
  currentStock: number;
  minStockLevel: number;
  isLow: boolean;
};
