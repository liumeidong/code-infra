import axios from 'axios';

export async function cancelOrder(orderId: string) {
  await axios.post(`/api/v1/orders/${orderId}/cancel`);
}
