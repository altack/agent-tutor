// Preloaded into every graded run and every runCode demonstration.
//
// signalStore() returns an injectable class, published in Angular's partial
// compilation format. Outside an Angular build nothing has linked it, so the
// first Injector.get() throws "needs to be compiled using the JIT compiler, but
// '@angular/compiler' is not available". Loading the compiler first lets
// Angular link it at runtime. signalState() and patchState() work without it.
import "@angular/compiler";
