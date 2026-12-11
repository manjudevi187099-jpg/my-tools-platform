export type PaymentModePreset =
  | 'upi_qr_only'
  | 'cash_only'
  | 'upi_and_cash'
  | 'gateway_only'
  | 'all';

export type PaymentMethod = 'upi_qr' | 'pay_at_counter' | 'razorpay' | 'cashfree';

export type PaymentStatus =
  | 'pending_payment'
  | 'customer_claimed_paid'
  | 'payment_verified'
  | 'rejected';

export type PrintStatus =
  | 'waiting_payment'
  | 'waiting_manual_approval'
  | 'authorized_for_print'
  | 'printing'
  | 'completed'
  | 'cancelled';

export interface PrintShop {
  id: string;
  shop_code: string;
  shop_name: string;
  owner_phone?: string | null;
  payment_mode_preset: PaymentModePreset;
  upi_qr_image_url?: string | null;
  upi_id?: string | null;
  bw_rate_per_page: number;
  color_rate_per_page: number;
  require_manual_print_approval: boolean;
  gateway_provider: 'none' | 'razorpay' | 'cashfree';
  gateway_key_id?: string | null;
  gateway_key_secret?: string | null;
  gateway_webhook_secret?: string | null;
  whatsapp_channel_url?: string | null;
  thank_you_message?: string | null;
  shop_address?: string | null;
  shop_timings?: string | null;
}

export interface PrintOrder {
  id: string;
  order_code: string;
  shop_id: string;
  customer_name: string;
  customer_phone?: string | null;
  document_name: string;
  document_storage_path?: string | null;
  document_url?: string | null;
  document_deleted_at?: string | null;
  total_pages: number;
  color_mode: 'bw' | 'color';
  copies: number;
  total_amount: number;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  print_status: PrintStatus;
  transaction_ref?: string | null;
  verified_by?: string | null;
  verified_at?: string | null;
  created_at: string;
}

export function getAllowedMethodsForShop(shop: PrintShop): {
  allowUpiQr: boolean;
  allowCash: boolean;
  allowGateway: boolean;
} {
  const hasGatewayKeys =
    shop.gateway_provider !== 'none' && Boolean(shop.gateway_key_id && shop.gateway_key_secret);

  switch (shop.payment_mode_preset) {
    case 'upi_qr_only':
      return { allowUpiQr: true, allowCash: false, allowGateway: false };
    case 'cash_only':
      return { allowUpiQr: false, allowCash: true, allowGateway: false };
    case 'upi_and_cash':
      return { allowUpiQr: true, allowCash: true, allowGateway: false };
    case 'gateway_only':
      // Fallback: if gateway is not configured yet, never break shop operations
      return hasGatewayKeys
        ? { allowUpiQr: false, allowCash: false, allowGateway: true }
        : { allowUpiQr: true, allowCash: true, allowGateway: false };
    case 'all':
    default:
      return { allowUpiQr: true, allowCash: true, allowGateway: hasGatewayKeys };
  }
}