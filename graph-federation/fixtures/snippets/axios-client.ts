import axios from 'axios';

const BASE_URL = 'https://payment-service';

export async function callRefund() {
  await axios.post(`${BASE_URL}/api/v1/refund`);
}

export async function callCancel(id: string) {
  await axios.post(`/api/v1/orders/${id}/cancel`);
}

export async function fetchHealth() {
  await fetch('/api/v1/health');
}
