package ru.mirea.exhibition.server;

import java.util.Map;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

@RestController
class LoginApi {
    @GetMapping("/api/login-token")
    Map<String,String> token(CsrfToken token) { return Map.of("token",token.getToken()); }
}
