import httpx

BASE_URL = "https://payment-service"


async def call_refund():
    await httpx.post(f"{BASE_URL}/api/v1/refund")

async def call_cancel(order_id: str):
    await httpx.post(f"{BASE_URL}/api/v1/orders/{order_id}/cancel")
