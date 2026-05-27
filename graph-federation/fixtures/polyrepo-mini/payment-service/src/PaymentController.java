import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class PaymentController {

    @PostMapping("/api/v1/refund")
    public RefundResponse refund() {
        return new RefundResponse();
    }
}
