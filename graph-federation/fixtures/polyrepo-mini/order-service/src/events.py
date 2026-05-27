from kafka import KafkaProducer

producer = KafkaProducer()


def publish_order_cancelled(order_id: str):
    producer.send("order.cancelled", value=order_id.encode())
