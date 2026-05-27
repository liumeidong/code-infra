from fastapi import APIRouter

router = APIRouter()


@router.post("/api/v1/orders/{order_id}/cancel")
async def cancel_order(order_id: str):
    ...
