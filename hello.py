name="Evan"
#print(f"{name}")

def fact1(n):
    ans=1
    for i in range(2,n+1):
        ans = ans *i
    return ans

print(fact1(6))