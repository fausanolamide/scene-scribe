import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Coins, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useTokens, TOKEN_PACKAGES } from '@/hooks/useTokens';
import { TokenDisplay } from '@/components/TokenDisplay';

function PaymentContent() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { 
    initiatePayment, 
    isInitiatingPayment, 
    verifyPayment, 
    isVerifyingPayment,
  } = useTokens();
  const [purchasingPackageId, setPurchasingPackageId] = useState<string | null>(null);

  const handlePurchase = (packageId: string) => {
    setPurchasingPackageId(packageId);
    initiatePayment(packageId);
  };

  useEffect(() => {
    const reference = searchParams.get('reference');
    if (reference) {
      verifyPayment(reference);
      navigate('/payment', { replace: true });
    }
  }, [searchParams, verifyPayment, navigate]);

  return (
    <div className="flex-1 p-4 md:p-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Buy Tokens</h1>
          <p className="text-muted-foreground mt-1">
            Purchase tokens to power AI models for your projects
          </p>
        </div>
        <div className="w-full lg:w-auto lg:min-w-[320px]">
          <TokenDisplay showClaimButton={true} />
        </div>
      </div>

      {/* Payment Verification */}
      {isVerifyingPayment && (
        <Card className="mb-8 border-primary">
          <CardContent className="flex items-center justify-center gap-3 py-6">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span>Verifying your payment...</span>
          </CardContent>
        </Card>
      )}

      {/* Token Packages */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 mb-8">
        {TOKEN_PACKAGES.map((pkg) => {
          const pricePerToken = pkg.tokens > 0 ? (pkg.amount / pkg.tokens).toFixed(1) : '0';
          const savings = pkg.tokens >= 10000 ? Math.round((1 - (pkg.amount / pkg.tokens) / 0.1) * 100) : 0;
          
          return (
            <Card 
              key={pkg.id} 
              className={`relative transition-shadow hover:shadow-lg ${
                pkg.popular ? 'ring-2 ring-primary' : ''
              }`}
            >
              {pkg.popular && (
                <Badge className="absolute -top-2.5 left-1/2 -translate-x-1/2">
                  Popular
                </Badge>
              )}
              
              <CardHeader className={pkg.popular ? 'pt-6' : ''}>
                <CardTitle className="text-lg">{pkg.name}</CardTitle>
                <CardDescription>
                  {pkg.isWaitlist ? 'Professional work' :
                   pkg.tokens < 6000 ? 'Try it out' : 
                   pkg.tokens < 15000 ? 'Regular use' : 
                   'Heavy projects'}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                {pkg.isWaitlist ? (
                  <div className="text-center py-6">
                    <p className="text-lg text-muted-foreground">
                      Unlimited access for studios and production teams
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <Coins className="h-5 w-5 text-primary" />
                        <span className="text-4xl font-bold">{pkg.tokens.toLocaleString()}</span>
                      </div>
                      <p className="text-sm text-muted-foreground">tokens</p>
                    </div>

                    <div className="text-center py-3 border-t border-b">
                      <p className="text-2xl font-semibold">₦{pkg.amount.toLocaleString()}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        ₦{pricePerToken} per token
                        {savings > 0 && (
                          <span className="text-primary font-medium ml-1">
                            · Save {savings}%
                          </span>
                        )}
                      </p>
                    </div>
                  </>
                )}
              </CardContent>

              <CardFooter>
                {pkg.isWaitlist ? (
                  <Button 
                    onClick={() => window.open('https://forms.gle/waitlist', '_blank')}
                    className="w-full"
                    variant="outline"
                  >
                    <Coins className="h-4 w-4 mr-2" />
                    Join Waiting List
                  </Button>
                ) : (
                  <Button 
                    onClick={() => handlePurchase(pkg.id)}
                    disabled={isInitiatingPayment}
                    className="w-full"
                    variant={pkg.popular ? 'default' : 'outline'}
                  >
                    {isInitiatingPayment && purchasingPackageId === pkg.id ? (
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    ) : (
                      <Coins className="h-4 w-4 mr-2" />
                    )}
                    Buy Now
                  </Button>
                )}
              </CardFooter>
            </Card>
          );
        })}
      </div>

      {/* Usage Guide */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Token Usage</CardTitle>
          <CardDescription>Estimated token costs for AI features</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-y-3 gap-x-8 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex justify-between sm:flex-col sm:gap-0.5">
              <span className="font-medium">Script Breakdown</span>
              <span className="text-muted-foreground text-sm">~5 tokens/page</span>
            </div>
            <div className="flex justify-between sm:flex-col sm:gap-0.5">
              <span className="font-medium">Image Gen</span>
              <span className="text-muted-foreground text-sm">~10 tokens/min</span>
            </div>
            <div className="flex justify-between sm:flex-col sm:gap-0.5">
              <span className="font-medium">3D Mesh Generation</span>
              <span className="text-muted-foreground text-sm">~15 tokens/model</span>
            </div>
            <div className="flex justify-between sm:flex-col sm:gap-0.5">
              <span className="font-medium">Audio Cleanup</span>
              <span className="text-muted-foreground text-sm">~3 tokens/min</span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function Payment() {
  return (
    <ProtectedRoute>
      <PaymentContent />
    </ProtectedRoute>
  );
}
