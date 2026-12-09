import crypto from "node:crypto";
import QRCode from "qrcode";

export interface PaymentIntentResult {
  gatewayName: string;
  gatewayChargeId: string;
  paymentMethod: "PROMPTPAY" | "CREDIT_CARD";
  amountSatang: number;
  qrDataUrl?: string;
  qrPayload?: string;
  checkoutUrl?: string;
  isMock: boolean;
}

export interface TransferResult {
  gatewayTransferId: string;
  status: "PAID" | "PROCESSING";
  isMock: boolean;
}

export interface PaymentGatewayAdapter {
  createCharge(params: {
    amountSatang: number;
    method: "PROMPTPAY" | "CREDIT_CARD";
    referenceCode: string;
    description: string;
  }): Promise<PaymentIntentResult>;

  createPayoutTransfer(params: {
    recipientId: string;
    amountSatang: number;
    referenceId: string;
  }): Promise<TransferResult>;

  refundCharge(params: {
    gatewayChargeId: string;
    amountSatang: number;
    reason: string;
  }): Promise<{ refundId: string; isMock: boolean }>;
}

class MockGatewayAdapter implements PaymentGatewayAdapter {
  async createCharge(params: {
    amountSatang: number;
    method: "PROMPTPAY" | "CREDIT_CARD";
    referenceCode: string;
    description: string;
  }): Promise<PaymentIntentResult> {
    const chargeId = `mock_chrg_${crypto.randomBytes(8).toString("hex")}`;
    const qrPayload = `PROMPTPAY|REF=${params.referenceCode}|AMT=${(params.amountSatang / 100).toFixed(2)}|CHRG=${chargeId}`;
    const qrDataUrl =
      params.method === "PROMPTPAY"
        ? await QRCode.toDataURL(qrPayload, { width: 240, margin: 1 })
        : undefined;

    return {
      gatewayName: "MOCK",
      gatewayChargeId: chargeId,
      paymentMethod: params.method,
      amountSatang: params.amountSatang,
      qrPayload,
      qrDataUrl,
      isMock: true,
    };
  }

  async createPayoutTransfer(params: {
    recipientId: string;
    amountSatang: number;
    referenceId: string;
  }): Promise<TransferResult> {
    return {
      gatewayTransferId: `mock_trf_${crypto.randomBytes(6).toString("hex")}`,
      status: "PAID",
      isMock: true,
    };
  }

  async refundCharge(params: {
    gatewayChargeId: string;
    amountSatang: number;
    reason: string;
  }): Promise<{ refundId: string; isMock: boolean }> {
    return {
      refundId: `mock_rfnd_${crypto.randomBytes(6).toString("hex")}`,
      isMock: true,
    };
  }
}

export function getPaymentGateway(): PaymentGatewayAdapter {
  // Future: switch on process.env.PAYMENT_GATEWAY_MODE === "OPN" | "STRIPE"
  return new MockGatewayAdapter();
}
