package ru.mirea.exhibition.server;

import javax.sql.DataSource;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.provisioning.JdbcUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.util.matcher.AntPathRequestMatcher;

@Configuration
class Access {
    @Bean
    JdbcUserDetailsManager users(DataSource source) {
        var users = new JdbcUserDetailsManager(source);
        users.setUsersByUsernameQuery("select login,password_hash,true from staff where login=?");
        users.setAuthoritiesByUsernameQuery("select login,'ROLE_' || role from staff where login=?");
        return users;
    }

    @Bean
    BCryptPasswordEncoder passwords() { return new BCryptPasswordEncoder(); }

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        return http.authorizeHttpRequests(a -> a
                .requestMatchers("/api/manage/**").hasRole("CURATOR")
                .requestMatchers("/curator.html","/api/staff/**").hasAnyRole("CURATOR","TECHNICIAN")
                .anyRequest().permitAll())
            .csrf(c -> c.ignoringRequestMatchers("/api/stands/**"))
            .formLogin(f -> f.loginPage("/login.html").loginProcessingUrl("/login")
                    .failureUrl("/login.html?error").defaultSuccessUrl("/curator.html", true).permitAll())
            .logout(l -> l.logoutSuccessUrl("/"))
            .exceptionHandling(e -> e.defaultAuthenticationEntryPointFor(
                    new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED), new AntPathRequestMatcher("/api/**")))
            .build();
    }
}
