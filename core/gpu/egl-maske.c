// gx-webfetch: duenne Zwischenschicht vor libEGL.so.1 (glvnd). Reicht jeden EGL-Aufruf unveraendert an die echte
// Bibliothek weiter (libEGL_gxecht.so.1 im selben Ordner, Verweis auf die System-libEGL) und ersetzt nur die Antwort
// von glGetString(GL_RENDERER) durch GXWF_GL_RENDERER (ohne diese Variable ein fester Ersatzname). So rechnet WebGL auf der echten GPU, ohne deren
// seltenen Namen preiszugeben. Alle EGL-Funktionen nehmen nur Ganzzahlen/Zeiger (<= 8 Argumente) - generische
// Weiterleitung ueber Registerbreite. Bauen: gpu/bauen.sh.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
typedef uintptr_t W;
typedef W (*gx_f8)(W, W, W, W, W, W, W, W);
typedef void (*gx_fn)(void);
#define GL_RENDERER 0x1F01
static void *echt;
static void *hole(const char *n) {
  if (!echt) echt = dlopen("libEGL_gxecht.so.1", RTLD_NOW | RTLD_LOCAL);
  return echt ? dlsym(echt, n) : 0;
}
static const unsigned char *(*echtGS)(unsigned int);
static const unsigned char *maskeGS(unsigned int n) {
  /* Review M20 N2: fail-closed - ohne GXWF_GL_RENDERER ein fester verbreiteter Name, nie der echte. */
  if (n == GL_RENDERER) { const char *m = getenv("GXWF_GL_RENDERER"); return (const unsigned char *)(m && *m ? m : "NVIDIA GeForce RTX 3060/PCIe/SSE2"); }
  if (!echtGS) { gx_fn (*gpa)(const char *) = (gx_fn (*)(const char *))hole("eglGetProcAddress");
    if (gpa) echtGS = (const unsigned char *(*)(unsigned int))gpa("glGetString"); }
  return echtGS ? echtGS(n) : 0;
}
gx_fn eglGetProcAddress(const char *name) {
  gx_fn (*gpa)(const char *) = (gx_fn (*)(const char *))hole("eglGetProcAddress");
  if (!gpa) return 0;
  if (name && strcmp(name, "glGetString") == 0) return (gx_fn)maskeGS;
  return gpa(name);
}
#define W8(n) W n(W a, W b, W c, W d, W e, W f, W g, W h) { static gx_f8 p; if (!p) p = (gx_f8)hole(#n); return p ? p(a, b, c, d, e, f, g, h) : 0; }
W8(eglBindAPI) W8(eglBindTexImage) W8(eglChooseConfig) W8(eglClientWaitSync) W8(eglCopyBuffers) W8(eglCreateContext)
W8(eglCreateImage) W8(eglCreatePbufferFromClientBuffer) W8(eglCreatePbufferSurface) W8(eglCreatePixmapSurface)
W8(eglCreatePlatformPixmapSurface) W8(eglCreatePlatformWindowSurface) W8(eglCreateSync) W8(eglCreateWindowSurface)
W8(eglDestroyContext) W8(eglDestroyImage) W8(eglDestroySurface) W8(eglDestroySync) W8(eglGetConfigAttrib)
W8(eglGetConfigs) W8(eglGetCurrentContext) W8(eglGetCurrentDisplay) W8(eglGetCurrentSurface) W8(eglGetDisplay)
W8(eglGetError) W8(eglGetPlatformDisplay) W8(eglGetSyncAttrib) W8(eglInitialize) W8(eglMakeCurrent) W8(eglQueryAPI)
W8(eglQueryContext) W8(eglQueryString) W8(eglQuerySurface) W8(eglReleaseTexImage) W8(eglReleaseThread)
W8(eglSurfaceAttrib) W8(eglSwapBuffers) W8(eglSwapInterval) W8(eglTerminate) W8(eglWaitClient) W8(eglWaitGL)
W8(eglWaitNative) W8(eglWaitSync)
