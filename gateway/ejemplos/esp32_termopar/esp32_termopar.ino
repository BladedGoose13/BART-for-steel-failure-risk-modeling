// Ejemplo (EJEMPLO, no probado en una planta): ESP32 + termopar tipo K con MAX31855 (o MAX6675) por SPI que envía la
// temperatura al gateway de Planta en vivo con POST /ingesta cada 5 s, por Wi-Fi.
//
// El nodo SOLO ENVÍA datos al gateway; no recibe órdenes ni escribe en ningún PLC/SCADA.
//
// Conexión (MAX31855 -> ESP32, pines de ejemplo; cámbialos abajo si usas otros):
//   VIN -> 3V3   GND -> GND   CLK (SCK) -> GPIO 18   DO (MISO) -> GPIO 19   CS -> GPIO 5
// Biblioteca: "Adafruit MAX31855 library" (Arduino IDE: Herramientas > Administrar bibliotecas).
// Con MAX6675 usa la biblioteca "MAX6675 library" y cambia la lectura (ver el comentario en leerTemperatura()).
//
// IMPORTANTE:
//  * Todo lo que dice CAMBIAR_* es un marcador: reemplázalo con tus valores. NO subas este archivo a un repositorio con
//    la clave del Wi-Fi ni el token reales.
//  * POST /ingesta viaja en HTTP sin cifrar (el gateway no tiene TLS): usa una red de confianza (VLAN de planta o Wi-Fi
//    aislado) y, si el gateway tiene GATEWAY_INGESTA_TOKEN, pon el mismo valor en TOKEN. Sin token la ingesta queda abierta.
//  * Para que el nodo llegue al gateway, el gateway debe escuchar en una interfaz de la red (GATEWAY_HOST=0.0.0.0).
//  * La base y la variable deben existir en el gateway: BASE con formato B07 y VARIABLE del esquema canónico
//    (aquí T_carga: termopar de prueba en la carga; también sirven T_gas_pv, T_campana_int, etc.).

#include <WiFi.h>
#include <HTTPClient.h>
#include <SPI.h>
#include <Adafruit_MAX31855.h>

// ---- Configuración (reemplaza los CAMBIAR_*) ------------------------------------------------------------------------
const char* WIFI_SSID  = "CAMBIAR_SSID";
const char* WIFI_CLAVE = "CAMBIAR_CLAVE";
const char* URL_GATEWAY = "http://CAMBIAR_IP_DEL_GATEWAY:8788/ingesta";   // puerto de ingesta (config/puertos.json)
const char* TOKEN = "";               // CAMBIAR_TOKEN: igual que GATEWAY_INGESTA_TOKEN del gateway; vacío si no se usa token
const char* BASE = "CAMBIAR_BASE";    // p. ej. "B07"
const char* VARIABLE = "T_carga";     // variable del esquema canónico (docs/08_datos.md)

const unsigned long PERIODO_MS = 5000;        // envío cada 5 s (el gateway espera ~5 s por lectura de ingesta)
const int REINTENTOS = 3;                     // intentos por envío antes de esperar al siguiente periodo
const unsigned long ESPERA_REINTENTO_MS = 1000;
const unsigned long TIEMPO_WIFI_MS = 20000;   // tiempo máximo para conectar al Wi-Fi antes de reintentar

// Pines SPI del MAX31855 (ejemplo)
const int PIN_CLK = 18, PIN_CS = 5, PIN_MISO = 19;
Adafruit_MAX31855 termopar(PIN_CLK, PIN_CS, PIN_MISO);

// ---- Wi-Fi -----------------------------------------------------------------------------------------------------------
bool conectarWifi() {
  if (WiFi.status() == WL_CONNECTED) return true;
  Serial.printf("Conectando a %s ", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_CLAVE);
  unsigned long inicio = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - inicio < TIEMPO_WIFI_MS) { delay(250); Serial.print("."); }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) { Serial.print("IP: "); Serial.println(WiFi.localIP()); return true; }
  Serial.println("No se pudo conectar al Wi-Fi");
  return false;
}

// ---- Termopar --------------------------------------------------------------------------------------------------------
// Devuelve false si el termopar está abierto o hay un fallo de la unión (NaN). En ese caso NO se envía nada: el gateway
// detecta la falta de datos con su regla de datos viejos (SENSOR_CONGELADO) y baja la calidad de la variable.
bool leerTemperatura(double &celsius) {
  double c = termopar.readCelsius();          // MAX6675: usa su biblioteca (p. ej. termopar.readCelsius()) igual que aquí
  if (isnan(c)) {
    uint8_t falla = termopar.readError();     // 1 = abierto, 2 = corto a GND, 4 = corto a VCC
    Serial.printf("Termopar sin lectura (código de falla %u)\n", falla);
    return false;
  }
  celsius = c;
  return true;
}

// ---- Envío -----------------------------------------------------------------------------------------------------------
// Cuerpo: {"base":"B07","variable":"T_carga","valor":412.5}   (sin "t": el gateway pone su propia hora, así no depende
// del reloj del ESP32). Respuestas del gateway: 202 aceptado, 400 dato inválido, 401 token, 413/415 formato.
bool enviar(double valor) {
  char cuerpo[160];
  snprintf(cuerpo, sizeof(cuerpo), "{\"base\":\"%s\",\"variable\":\"%s\",\"valor\":%.2f}", BASE, VARIABLE, valor);
  for (int intento = 1; intento <= REINTENTOS; intento++) {
    if (!conectarWifi()) return false;
    HTTPClient http;
    http.setTimeout(4000);
    if (!http.begin(URL_GATEWAY)) { Serial.println("URL inválida"); return false; }
    http.addHeader("Content-Type", "application/json");
    if (strlen(TOKEN) > 0) { String auth = String("Bearer ") + TOKEN; http.addHeader("Authorization", auth); }
    int codigo = http.POST((uint8_t*)cuerpo, strlen(cuerpo));
    if (codigo == 202) { Serial.printf("Enviado: %s\n", cuerpo); http.end(); return true; }
    Serial.printf("Intento %d/%d: HTTP %d %s\n", intento, REINTENTOS, codigo, codigo > 0 ? http.getString().c_str() : http.errorToString(codigo).c_str());
    http.end();
    if (codigo == 400 || codigo == 401 || codigo == 413 || codigo == 415) return false;   // reintentar no ayuda: revisa BASE, VARIABLE o TOKEN
    delay(ESPERA_REINTENTO_MS);
  }
  return false;
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("ESP32 termopar -> gateway (ejemplo)");
  if (!termopar.begin()) Serial.println("No se encontró el MAX31855: revisa el cableado");
  conectarWifi();
}

void loop() {
  static unsigned long ultimo = 0;
  unsigned long ahora = millis();
  if (ahora - ultimo >= PERIODO_MS) {
    ultimo = ahora;
    double c;
    if (leerTemperatura(c)) enviar(c);
  }
  delay(50);
}
