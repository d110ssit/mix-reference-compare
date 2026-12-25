<?php

namespace App\Enums;

enum ComparisonStatus: string
{
    case Uploading = 'uploading';
    case Received = 'received';
    case Analyzing = 'analyzing';
    case Completed = 'completed';
    case Failed = 'failed';
}
