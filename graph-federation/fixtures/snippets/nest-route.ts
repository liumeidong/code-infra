import { Controller, Post } from '@nestjs/common';

@Controller('api/v1/orders')
export class OrdersController {
  @Post(':id/cancel')
  async cancelOrder() {
    // ...
  }
}
