# Order cancel flow

Cancelling an order calls **payment-service** to issue a refund, then publishes to the `order.cancelled` Kafka topic.
