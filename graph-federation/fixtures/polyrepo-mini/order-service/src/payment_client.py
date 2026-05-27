import httpx
import os

PAYMENT_BASE_URL = os.getenv("PAYMENT_BASE_URL", "http://payment-service")


async def refund_order(order_id: str):
    await httpx.post(f"{PAYMENT_BASE_URL}/api/v1/refund", json={"order_id": order_id})
