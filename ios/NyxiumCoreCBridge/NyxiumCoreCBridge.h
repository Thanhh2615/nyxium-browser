#ifndef NYXIUM_CORE_C_BRIDGE_H_
#define NYXIUM_CORE_C_BRIDGE_H_

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

bool nyxium_is_forbidden_ip(const char* ip_utf8);
bool nyxium_is_localhost_domain(const char* host_utf8);
bool nyxium_validate_destination_url(const char* url_utf8,
                                     bool allow_private,
                                     char* reason_buf,
                                     size_t reason_cap,
                                     char* host_buf,
                                     size_t host_cap,
                                     uint16_t* out_port);
uint32_t nyxium_fnv1a32_nonzero(const char* input_utf8);
bool nyxium_constant_time_equals(const char* a_utf8, const char* b_utf8);
size_t nyxium_encode_config_line(const char* plain_utf8, char* out_buf, size_t out_cap);
size_t nyxium_decode_config_line(const char* encoded_utf8, char* out_buf, size_t out_cap);

#ifdef __cplusplus
}
#endif

#endif  // NYXIUM_CORE_C_BRIDGE_H_
