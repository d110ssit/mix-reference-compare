<?php

namespace App\Exceptions;

use RuntimeException;

/** メッセージを、そのまま利用者に見せてよい失敗 */
class AnalysisException extends RuntimeException {}
