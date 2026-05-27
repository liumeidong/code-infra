import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/orders")
public class OrdersController {

    @PostMapping("/{id}/cancel")
    public ResponseEntity<?> cancelOrder() {
        // ...
    }
}
