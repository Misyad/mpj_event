<?php

namespace App\Modules\Event\Requests;

use Illuminate\Foundation\Http\FormRequest;

class FinanceTransactionRequest extends FormRequest
{
    public function authorize(): bool { return true; }
    public function rules(): array
    {
        return [
            'type' => 'required|in:income,expense',
            'category_id' => 'required|string|max:36|exists:event_finance_categories,id',
            'title' => 'required|string|max:255',
            'description' => 'nullable|string',
            'amount' => 'required|integer|min:1',
            'transaction_date' => 'nullable|date',
            'proof_path' => 'nullable|string|max:500',
        ];
    }
}
