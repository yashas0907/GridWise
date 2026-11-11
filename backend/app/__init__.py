"""GridWise backend application package."""

import os

# NumPy's BLAS library reserves memory for every CPU thread when it loads. The matrices
# in this app are tiny (24-hour vectors), so extra BLAS threads add nothing but memory use,
# and on small or memory-constrained machines the allocation can fail with
# "OpenBLAS error: Memory allocation still failed". Must be set before NumPy is imported;
# an explicit OPENBLAS_NUM_THREADS in the environment still wins.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

__version__ = "0.1.0"
